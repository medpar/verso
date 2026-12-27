import { popToRoot, type LaunchProps } from "@raycast/api";
import { Connect } from "./views/connect";

export default function Command({ arguments: { address } }: LaunchProps<{ arguments: Arguments.Connect }>) {
  return <Connect address={address || undefined} onDone={popToRoot} />;
}
