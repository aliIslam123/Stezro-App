import dotenv from "dotenv";
dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? "sterzo-dev-jwt-secret-change-in-production",
  signedUrlSecret: process.env.SIGNED_URL_SECRET ?? "sterzo-dev-signed-url-secret",
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3001,http://localhost:3002").split(","),
};
