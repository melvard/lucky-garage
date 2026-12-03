/** Vite `?url` imports: the bundled file's URL (hashed and precached in builds). */
declare module "*.wasm?url" {
  const url: string;
  export default url;
}
