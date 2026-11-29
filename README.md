# Cthulhu Prompt - A Note Taking App, for Prompts!

Are you having trouble keeping track of all the AI prompts you're writing? Cthulhu Prompt can help!

Cthulhu Prompt is a lightweight prompt editor and organizer that helps you write better prompts for your AI tools.

## Features

- Write prompts in a familiar editor with Markdown support.
- Browse all your prompts on a single screen with infinite scrolling.
- Runs locally and quickly without any cloud or internet requirements.
- Saves each workspace locally in its own SQLite database.
- A simple interface with good performance. No elements flashing or popping in!
- Works with any agentic interface - Just hit the copy button to get your templated prompt in your clipboard.

## Getting Started

### Install Cthulhu Prompt

Cthulhu Prompt runs on Windows. Download one of these files from the [latest release](https://github.com/coxthulhu/Cthulhu-Prompt/releases/latest):

- **Installer** (`CthulhuPrompt_<version>_Windows_Setup.exe`) - Installs Cthulhu Prompt and adds a desktop shortcut. It can download updates and restart itself from the **App updates** button (the download icon) in the title bar.
- **Portable** (`CthulhuPrompt_<version>_Windows_Portable.exe`) - Runs without installing. It tells you when a new version is available, but you download the new version from GitHub Releases yourself.

If Windows SmartScreen shows "Windows protected your PC" the first time you run it, click **More info**, then **Run anyway**.

### Your First Prompt

The first time you start Cthulhu Prompt, it creates a **Default Workspace** with example content and opens the **Welcome** guide. The workspace's three collections, **My Prompts**, **My Templates**, and **My Routines**, open in tabs at the top of the window.

1. **Write a template (optional).** In the **My Templates** tab, write reusable instructions for how the AI should work, like investigating a bug or implementing a feature with Q&A. Your prompt's text is added to the template when you copy it.
2. **Add a prompt.** In the **My Prompts** tab, describe the change you want the AI to make, with context, requirements, and details. Name your prompts and group them into categories.
3. **Copy it.** In the prompt editor, click **Select Template and Copy** (the lightning bolt) to choose a template, or no template, and copy the combined text.
4. **Paste it into your AI tool.** When the AI finishes, check off the prompt to move it to Completed.

Use **My Routines** for work you do repeatedly, so you can copy the same routine whenever you need it.

To open another collection, click **+** (New Tab) in the title bar and choose it from the list. Click **Welcome** on the Home screen to see the guide again.

### Managing Workspaces

Each workspace is saved in its own SQLite database. Manage them from the Home screen:

- **Create** makes a new workspace. Its name is also used for the file name, and you can choose whether to add examples.
- **Open** switches to another workspace.
- **Rename** and **Close** act on the current workspace.
- The button beside the workspace path shows its database file in Explorer.

Both the installed and portable versions store workspaces in `%APPDATA%\CthulhuPrompt\Workspaces`.

### Build from Source

Building requires Windows, Node.js 22.12.0 (see `.nvmrc`), and npm 11.19.0, which `package.json` requires.

```
npm ci
npm run dev
```

`npm run dev` starts the app in development mode, which keeps its own data in `%APPDATA%\CthulhuPromptDev`.
