import { Config } from "@remotion/cli/config";
import fs from "fs";

// Use a locally installed headless Chrome when one is present (no download needed).
const local = "/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell";
if (fs.existsSync(local)) Config.setBrowserExecutable(local);
Config.setVideoImageFormat("png");
Config.setConcurrency(4);
