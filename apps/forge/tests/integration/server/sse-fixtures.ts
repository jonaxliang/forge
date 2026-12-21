export async function readSseEvent(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  eventName: string
) {
  const decoder = new TextDecoder();
  let buffer = "";

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const chunk = await Promise.race([
      reader.read(),
      new Promise<ReadableStreamReadResult<Uint8Array>>((_, reject) => {
        setTimeout(() => reject(new Error(`Timed out waiting for ${eventName}`)), 50);
      })
    ]);

    if (chunk.done) {
      throw new Error(`SSE stream ended before ${eventName}`);
    }

    buffer += decoder.decode(chunk.value, { stream: true });

    const messages = buffer.split("\n\n");
    buffer = messages.pop() ?? "";

    for (const message of messages) {
      const event = message
        .split("\n")
        .find((line) => line.startsWith("event: "))
        ?.slice("event: ".length);
      const data = message
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => line.slice("data: ".length))
        .join("\n");

      if (event === eventName) {
        return JSON.parse(data) as unknown;
      }
    }
  }

  throw new Error(`Timed out waiting for ${eventName}`);
}
