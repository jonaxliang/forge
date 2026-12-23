export const taskImageLimit = 4;
export const taskImageBytes = 5 * 1024 * 1024;
export const taskImageTypes = ["image/png", "image/jpeg", "image/webp"];

export function taskImageRef(id: string) {
  return "[forge-image:" + id + "]";
}

export function parseTaskImages(message: string) {
  const ids: string[] = [];
  const text = message.replace(/\[forge-image:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\]/g, (_, id: string) => {
    ids.push(id);
    return "";
  });
  return { ids, text: ids.length ? text.trim() : text };
}
