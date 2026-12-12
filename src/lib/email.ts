import { Resend } from "resend";
import { getRuntimeEnv } from "@/lib/runtime-env";

type Mail = { to: string; subject: string; html: string };
export interface EmailTransport { send(message: Mail): Promise<void> }
export class ResendTransport implements EmailTransport {
  async send(message: Mail) {
    const key = getRuntimeEnv("RESEND_API_KEY");
    const from = getRuntimeEnv("EMAIL_FROM");
    if (!key || !from) throw new Error("Email delivery is not configured. Contact the site administrator.");
    const result = await new Resend(key).emails.send({ from, ...message });
    if (result.error) throw new Error("Email delivery failed. Please try again later.");
  }
}
/** Tests may inject a mock; production always uses ResendTransport. */
export class MockEmailTransport implements EmailTransport { readonly sent: Mail[] = []; async send(message: Mail) { this.sent.push(message); } }
export const emailTransport: EmailTransport = new ResendTransport();
