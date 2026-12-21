// `fix-webm-duration` ships no type declarations; this covers the part we
// use (the promise form, with options as the third argument).
declare module "fix-webm-duration" {
  interface FixWebmOptions {
    logger?: boolean | ((message: string) => void);
  }
  function fixWebmDuration(
    blob: Blob,
    duration: number,
    options?: FixWebmOptions,
  ): Promise<Blob>;
  export default fixWebmDuration;
}
