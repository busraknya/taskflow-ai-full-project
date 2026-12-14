/**
 * Reads emails caught by Mailpit (the dev-mail profile), so tests can follow
 * invitation and password-reset links like a real person.
 */
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';

interface Summary {
  ID: string;
  Subject: string;
}

/** Waits for the newest email to `to` and returns its first link that contains `path`. */
export async function linkFromEmail(to: string, path: string, timeoutMs = 30_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const { messages = [] } = (await search.json()) as { messages?: Summary[] };
    if (messages.length > 0) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`);
      const { Text } = (await message.json()) as { Text: string };
      const link = Text.match(/https?:\/\/\S+/g)?.find((url) => url.includes(path));
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No email to ${to} with a link to ${path} within ${timeoutMs} ms.`);
}
