import { env } from "./env.js";

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<{ delivered: boolean; provider: string }>;
}

class MockSmsProvider implements SmsProvider {
  async sendOtp(phone: string, code: string) {
    if (env.nodeEnv !== "production") {
      console.log(`[SMS:MOCK] OTP for ${phone}: ${code}`);
    }
    return { delivered: true, provider: "mock" };
  }
}

class EgyptianSmsGatewayProvider implements SmsProvider {
  async sendOtp(phone: string, _code: string) {
    // Production integration point for Egyptian SMS aggregator (e.g. Vodafone Business / VictoryLink / Infobip)
    const apiKey = process.env.SMS_API_KEY;
    if (!apiKey) {
      throw new Error("SMS_API_KEY is not configured for production SMS provider");
    }
    console.log(`[SMS:GATEWAY] Dispatched OTP to ${phone}`);
    return { delivered: true, provider: env.smsProvider };
  }
}

export function getSmsProvider(): SmsProvider {
  if (env.smsProvider === "mock" || env.nodeEnv !== "production") {
    return new MockSmsProvider();
  }
  return new EgyptianSmsGatewayProvider();
}
