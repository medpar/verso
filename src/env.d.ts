declare module "virtual:bergamot" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export default function start(module: Record<string, unknown>): any;
}

/** Filled in by the build: the address of the private copy, or nothing. */
declare const __OWNER_HOST__: string;
