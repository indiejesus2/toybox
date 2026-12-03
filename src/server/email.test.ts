import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

import { sendEmail } from "@/server/email";

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ data: { id: "1" }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

function resendEnv() {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "Toybox <hello@example.com>");
}

describe("sendEmail", () => {
  it("production without RESEND_API_KEY throws on send", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "Toybox <hello@example.com>");
    await expect(sendEmail({ to: "a@example.com", subject: "Hi", text: "Body" })).rejects.toThrow(
      "Missing required setting: RESEND_API_KEY",
    );
    expect(send).not.toHaveBeenCalled();
  });

  it("production without EMAIL_FROM throws on send", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "");
    await expect(sendEmail({ to: "a@example.com", subject: "Hi", text: "Body" })).rejects.toThrow(
      "Missing required setting: EMAIL_FROM",
    );
  });

  it("dev without a key logs to the console", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RESEND_API_KEY", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await sendEmail({ to: "a@example.com", subject: "Hi", text: "Body" });
    expect(info).toHaveBeenCalledWith(expect.stringContaining("to=a@example.com subject=Hi"));
    expect(send).not.toHaveBeenCalled();
    info.mockRestore();
  });

  it("resend mode sends from EMAIL_FROM", async () => {
    resendEnv();
    await sendEmail({ to: "a@example.com", subject: "Hi", text: "Body" });
    expect(send).toHaveBeenCalledWith({
      from: "Toybox <hello@example.com>",
      to: "a@example.com",
      subject: "Hi",
      text: "Body",
    });
  });

  it("subject CR/LF become spaces", async () => {
    resendEnv();
    await sendEmail({ to: "a@example.com", subject: "Hi\r\nBcc: x", text: "Body" });
    const subject = send.mock.calls[0][0].subject as string;
    expect(subject).toBe("Hi  Bcc: x");
    expect(subject).not.toMatch(/[\r\n]/);
  });

  it("console mode also strips CR/LF from the subject", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await sendEmail({ to: "a@example.com", subject: "Hi\r\nBcc: x", text: "Body" });
    expect(info.mock.calls[0][0]).toContain("subject=Hi  Bcc: x\n");
    info.mockRestore();
  });

  it("resend error surfaces", async () => {
    resendEnv();
    send.mockResolvedValue({ data: null, error: { message: "bad" } });
    await expect(sendEmail({ to: "a@example.com", subject: "Hi", text: "Body" })).rejects.toThrow("Email failed: bad");
  });
});
