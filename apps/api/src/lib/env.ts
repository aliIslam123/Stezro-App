import dotenv from "dotenv";
dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? "sterzo-dev-jwt-secret-change-in-production",
  otpTtlSeconds: Number(process.env.OTP_TTL_SECONDS ?? 300),
  otpResendCooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS ?? 30),
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS ?? 5),
  devOtpBypassCode: process.env.NODE_ENV === "production" ? undefined : (process.env.DEV_OTP_BYPASS_CODE ?? "123456"),
  smsProvider: process.env.SMS_PROVIDER ?? "mock",
  signedUrlSecret: process.env.SIGNED_URL_SECRET ?? "sterzo-dev-signed-url-secret",
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3001,http://localhost:3002").split(","),
};
