import type { SettingDefinitionGroup } from "obsidian";

export function privacyNotice(): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "How Google access works",
    items: [
      {
        name: "What is sent where",
        desc: "Signing in goes through Oogle's sign in service, which adds Oogle's app credentials and passes tokens on. It stores and logs nothing. Your tasks, events and files travel straight between Obsidian and Google.",
      },
      {
        name: "Where tokens are kept",
        desc: "In this device's secret storage, never in your vault. Each device signs in on its own.",
      },
    ],
  };
}
