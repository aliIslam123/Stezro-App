/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath: process.env.NEXT_PUBLIC_BASE_PATH ?? "/partner",
  images: { unoptimized: true },
};
export default nextConfig;
