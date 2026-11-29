/// <reference types="vite/client" />
declare module "highs/runtime?url" {
  const url: string;
  export default url;
}
declare module "virtual:brand" {
  const brand: { logo: string; name: string; short: string } | null;
  export default brand;
}
