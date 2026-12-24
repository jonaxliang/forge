const directedChange = /(?:并且?|然后|再|同时|之后|接着)\s*(?:直接)?(?:修复|修改|实现|重构|更新|添加|解决|迁移|开发|执行|落地)|\b(?:and|then)\s+(?:then\s+)?(?:fix|implement|change|update|refactor|migrate|add|build|execute)\b/i;
const planning = /^(?:先(?:做)?规划|制定计划|plan\b|outline\b)/i;

export function classifyRequest(request: string) {
  const text = request.trim();
  const risk = /迁移|鉴权|权限|支付|安全|架构|跨模块|重构|并发|数据库|migration|migrate|auth\b|authentication|permission|payment|security|architect|refactor|concurren|database/i.test(text);
  const needsPlan = risk || /全站|整个网站|跨页面|全局改版|site[- ]wide|across (?:all |multiple )?pages/i.test(text) ||
    planning.test(text.replace(/^(?:请(?:帮我)?|帮我|please\b)\s*/i, "")) && directedChange.test(text);
  const complex = needsPlan || text.length > 800;
  const cosmetic = /文案|错别字|拼写|注释|间距|颜色|翻译|\b(typos?|spelling|spacing|comments?|translate|wording)\b/i.test(text);
  const implementation = /实现|新增功能|逻辑|接口|失败|崩溃|异常|报错|\b(implement|logic|api|crash|failure|error|bug)\b/i.test(text);
  const simple = !complex && text.length < 180 && cosmetic && !implementation;
  return { risk, needsPlan, complex, simple, category: complex ? "complex" : simple ? "simple" : "standard" };
}

export function suggestsImplementation(message: string) {
  const text = message.trim();
  if (/[?？]|只读|不要|暂不|先不|别改|do not|don't|read.only/i.test(text)) return false;
  return /^(?:(?:好的?|可以|确认)[，, ]*)?(?:请|那|你|先|直接|都|全部|开始|按计划|按方案|只|\s|P[012]|和|、)*(?:实施|实现|执行|优化|修复|开发|改|做)/i.test(text) ||
    /^(?:please\s+)?(?:implement|apply|fix|go ahead|proceed)\b/i.test(text);
}

const reviewRequested = /评审|复核|审计|审查|人工确认|\b(?:review|audit|sign.off)\b/i;

export function adjustmentFile(goal: string) {
  const files = new Set(goal.match(/[\w./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|json|toml|ya?ml|css|vue)\b/gi));
  const [name] = files;
  return files.size === 1 && name && !name.startsWith("/") && !name.split("/").includes("..")
    ? name.replace(/^\.\//, "") : undefined;
}

export function isCheckedAdjustment(goal: string, checks: string) {
  if (goal.length > 240 || classifyRequest(goal).complex || directedChange.test(goal) || reviewRequested.test(goal)) return false;
  if (/删除|部署|发布|重写|新增|密码|密钥|登录|加密|限流|配额|\b(?:delete|deploy|publish|rewrite|password|secret|login|crypto|quota|rate limit|billing|schema|production)\b/i.test(goal)) return false;
  if (!adjustmentFile(goal) || /多个文件|所有文件|\b(?:multiple files|all files)\b/i.test(goal)) return false;
  const numeric = /(?:上限|限制|大小|数量|超时|间隔|阈值|常量|默认值|\b(?:limit|size|count|timeout|interval|threshold|constant|default)\b)[^\n。;；]{0,48}\d/i;
  if (!numeric.test(goal) || !/(?:修改|调整|改为|更新|设置|调到|改成|\b(?:set|implement|change|adjust|update|increase|reduce|raise)\b)/i.test(goal)) return false;
  return checks.split(/\r?\n/).some(command =>
    /^(?:(?:npm|pnpm|yarn|bun|go|cargo|node|npx|python3?)\s+(?:run\s+|-m\s+)?(?:--)?(?:test|pytest|vitest|jest|unittest)|pytest|vitest|jest|diff|cmp|compare|assert)(?:\s|$)/i.test(command.trim()) &&
    !/[;&|<>$'"\x60]/.test(command));
}

export function goalStrategy(goal: string, checks: string) {
  const text = goal.trim();
  const request = text.replace(/^(?:请(?:帮我)?|帮我|please\b)\s*/i, "");
  const restricted = /只读|不要改|不要修改|仅分析|只分析|(?:禁止|无需|不允许|不得|暂不|先不|不)(?:直接)?(?:改|修改|写入|修复|变更|动)(?:代码|文件|仓库|项目)/;
  const readOnly = /\bread[ -]only\b|(?:do not|don't|never) (edit|modify|change|write|fix)|without (editing|modifying|changing)|\bno (changes|edits)\b/i;
  if (restricted.test(text) || readOnly.test(text)) return "analysis";
  if (/^(只做规划|仅规划|只制定计划|plan only\b)/i.test(request)) return "plan";
  if (planning.test(request)) return directedChange.test(request) ? "loop" : "plan";
  if (/^(如何|怎么|解释|分析如何|分析怎么|how\b|explain\b)/i.test(request)) return "analysis";
  const change = directedChange.test(text);
  if (!change && (/^(?:看看|检查|巡检|评估|找出|inspect\b|audit\b)/i.test(request) ||
      /(?:有(?:没有|哪些|什么)|是否|吗[？?]?$|what (?:else|can|should)|are there)/i.test(request)) &&
      !/^(?:修复|实现|新增|重构|优化|fix\b|implement\b)|[，,。]\s*(?:请)?(?:都|全部|直接)?(?:修复|实现|优化|重构)/i.test(request)) return "analysis";
  if (!change && /^(分析|排查|查看|审查|analy[sz]e\b|review\b|investigate\b)/i.test(request)) return "analysis";
  const { simple, complex } = classifyRequest(text);
  if (reviewRequested.test(text)) return "loop";
  if (simple || isCheckedAdjustment(text, checks)) return "quick";
  if (complex || change || checks.trim() || /修复|重构|实现|迁移|\b(fix|implement|refactor|migrate)\b/i.test(text)) return "loop";
  return "quick";
}
