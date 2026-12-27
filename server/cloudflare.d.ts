declare module "cloudflare:workers" {
  /** The part that server/worker.ts uses. */
  export class DurableObject {
    ctx: { storage: { get(name: string): Promise<unknown>; put(name: string, value: unknown): Promise<void> } };
  }
}
