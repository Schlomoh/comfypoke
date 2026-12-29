import { notify } from "@/ui/notify";

export function copyPrompt(text: string) {
  navigator.clipboard?.writeText(text).then(
    () => notify("Prompt copied"),
    () => notify("Could not copy the prompt", { bad: true }),
  );
}
