# Discord Line-In Music Bot

A Discord voice bot that streams live audio from your PC's **Line-In / USB audio input** into a Discord voice channel.

This is useful if you want to play audio from an external mixer, phone, music player, DJ controller, console, or any line-level source directly into Discord.

---

## Features

- Streams live audio from a Windows Line-In or USB sound device
- Uses FFmpeg to capture audio
- Sends audio to a Discord voice channel
- Supports slash commands:
  - `/linein` - start streaming
  - `/stoplinein` - stop streaming and disconnect
  - `/linevolume` - adjust stream volume
- Designed for high-quality Discord voice audio
- Works best with 48 kHz stereo input

---

## Important Notes

Discord voice is **not lossless**. Even if your source is high quality, Discord will still compress the final voice stream.

For best quality:

- Use a clean Line-In or USB audio interface
- Set your audio device to **48,000 Hz**
- Avoid clipping/red input levels
- Set the Discord voice channel bitrate as high as your server allows
- Use a stable internet connection

Also, only stream audio that you own, created, licensed, or have permission to broadcast.

---

## Requirements

### Software

- Node.js  
  - Recommended: **Node.js 22 LTS or newer**
  - Node 22 is preferred for current Discord voice compatibility
- FFmpeg
- A Discord bot application
- Windows PC with Line-In or USB audio input

### Node packages

The bot uses:

```bash
discord.js
@discordjs/voice
@discordjs/opus
sodium-native
@snazzah/davey
dotenv
```

---

## 1. Create the Discord Bot

1. Go to:

```txt
https://discord.com/developers/applications
```

2. Click **New Application**
3. Enter a name, for example:

```txt
Line In
```

4. Open the application.

---

## 2. Get the Client ID

Inside the Discord Developer Portal:

1. Go to **General Information**
2. Copy the **Application ID**

This will be used as your:

```env
CLIENT_ID=
```

---

## 3. Generate the Bot Token

1. Go to **Bot**
2. Click **Reset Token**
3. Copy the token

This will be used as:

```env
DISCORD_TOKEN=
```

Important: never share your bot token publicly.

If you accidentally expose it, reset the token immediately.

---

## 4. Invite the Bot to Your Server

In the Developer Portal:

1. Go to **OAuth2**
2. Open **URL Generator**
3. Under **Scopes**, check:

```txt
bot
applications.commands
```

4. Under **Bot Permissions**, check:

```txt
View Channels
Connect
Speak
Use Voice Activity
```

5. Open the generated URL and invite the bot to your server.

---

## 5. Enable Discord Developer Mode

In Discord:

1. Open **User Settings**
2. Go to **Advanced**
3. Enable **Developer Mode**

Then:

- Right-click your server
- Click **Copy Server ID**

This will be used as:

```env
GUILD_ID=
```

---

## 6. Install FFmpeg

Download FFmpeg from:

```txt
https://ffmpeg.org/download.html
```

Make sure FFmpeg is added to your system PATH.

Test it:

```bash
ffmpeg -version
```

If this command works, FFmpeg is installed correctly.

---

## 7. Create the Project

```bash
mkdir discord-linein-bot
cd discord-linein-bot
npm init -y
```

Edit `package.json` and make sure it includes:

```json
{
  "type": "module",
  "scripts": {
    "deploy": "node deploy-commands.js",
    "start": "node index.js"
  }
}
```

---

## 8. Install Dependencies

Recommended install command:

```bash
npm install discord.js @discordjs/voice @discordjs/opus sodium-native @snazzah/davey dotenv
```

If you need to reinstall cleanly:

```bash
rmdir /s /q node_modules
del package-lock.json
npm install
```

---

## 9. Find Your Line-In Device Name

Run:

```bash
ffmpeg -list_devices true -f dshow -i dummy
```

Look for your Line-In or USB input device.

Example device names:

```txt
Line In (Realtek(R) Audio)
Line (USB Sound Device)
Microphone (USB Audio Device)
Stereo Mix (Realtek(R) Audio)
```

Copy the exact device name.

---

## 10. Create `.env`

Create a file named:

```txt
.env
```

Example:

```env
DISCORD_TOKEN=your_bot_token_here
CLIENT_ID=your_application_id_here
GUILD_ID=your_server_id_here
AUDIO_DEVICE=Line (USB Sound Device)
```

Replace the values with your real bot token, application ID, server ID, and audio device name.

---

## 11. Create `deploy-commands.js`

```js
import "dotenv/config";
import { REST, Routes, SlashCommandBuilder } from "discord.js";

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;

if (!DISCORD_TOKEN) {
  throw new Error("Missing DISCORD_TOKEN in .env");
}

if (!CLIENT_ID) {
  throw new Error("Missing CLIENT_ID in .env");
}

if (!GUILD_ID) {
  throw new Error("Missing GUILD_ID in .env");
}

const commands = [
  new SlashCommandBuilder()
    .setName("linein")
    .setDescription("Start streaming the PC line-in audio to your voice channel"),

  new SlashCommandBuilder()
    .setName("stoplinein")
    .setDescription("Stop the line-in stream and disconnect the bot"),

  new SlashCommandBuilder()
    .setName("linevolume")
    .setDescription("Set line-in stream volume")
    .addNumberOption((option) =>
      option
        .setName("level")
        .setDescription("Volume level, example: 0.5, 1.0, 1.5")
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(2)
    ),
].map((command) => command.toJSON());

const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

await rest.put(
  Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
  { body: commands }
);

console.log("Slash commands deployed.");
```

---

## 12. Create `index.js`

```js
import "dotenv/config";
import { spawn } from "node:child_process";
import { Client, GatewayIntentBits, Events } from "discord.js";
import {
  joinVoiceChannel,
  getVoiceConnection,
  createAudioPlayer,
  createAudioResource,
  StreamType,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
} from "@discordjs/voice";

const { DISCORD_TOKEN, AUDIO_DEVICE } = process.env;

if (!DISCORD_TOKEN) {
  throw new Error("Missing DISCORD_TOKEN in .env");
}

if (!AUDIO_DEVICE) {
  throw new Error("Missing AUDIO_DEVICE in .env");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

let connection = null;
let player = null;
let ffmpeg = null;
let currentResource = null;
let currentVolume = 1.0;

function buildFfmpegArgs() {
  return [
    "-hide_banner",
    "-loglevel",
    "warning",

    "-f",
    "dshow",

    "-rtbufsize",
    "512M",
    "-thread_queue_size",
    "1024",

    "-i",
    `audio=${AUDIO_DEVICE}`,

    "-vn",

    "-ac",
    "2",
    "-ar",
    "48000",
    "-sample_fmt",
    "s16",

    "-af",
    "aresample=async=1:first_pts=0",

    "-f",
    "s16le",
    "pipe:1",
  ];
}

function stopFfmpeg() {
  if (ffmpeg) {
    console.log("[FFmpeg] stopping...");
    ffmpeg.kill("SIGTERM");
    ffmpeg = null;
  }

  currentResource = null;
}

function createPlayerIfNeeded() {
  if (!player) {
    player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Play,
      },
    });

    player.on("stateChange", (oldState, newState) => {
      console.log(`[Player] ${oldState.status} -> ${newState.status}`);
    });

    player.on("error", (error) => {
      console.error("[Player error]", error);
    });
  }

  return player;
}

function startLineInStream() {
  const audioPlayer = createPlayerIfNeeded();

  stopFfmpeg();

  console.log(`[FFmpeg] starting line-in capture: ${AUDIO_DEVICE}`);

  ffmpeg = spawn("ffmpeg", buildFfmpegArgs(), {
    stdio: ["ignore", "pipe", "pipe"],
  });

  ffmpeg.stderr.on("data", (data) => {
    const msg = data.toString().trim();
    if (msg) {
      console.log("[FFmpeg]", msg);
    }
  });

  ffmpeg.on("error", (error) => {
    console.error("[FFmpeg error]", error);
  });

  ffmpeg.on("close", (code) => {
    console.log(`[FFmpeg] exited with code ${code}`);

    if (currentResource) {
      currentResource = null;
    }
  });

  currentResource = createAudioResource(ffmpeg.stdout, {
    inputType: StreamType.Raw,
    inlineVolume: true,
  });

  if (currentResource.volume) {
    currentResource.volume.setVolume(currentVolume);
  }

  audioPlayer.play(currentResource);
}

function destroyVoiceConnection() {
  stopFfmpeg();

  if (player) {
    player.stop(true);
    player = null;
  }

  if (connection) {
    connection.destroy();
    connection = null;
  }
}

async function connectToVoiceChannel(voiceChannel) {
  const existingConnection = getVoiceConnection(voiceChannel.guild.id);

  if (existingConnection) {
    console.log("[Voice] destroying old/stale connection");
    existingConnection.destroy();
  }

  connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: voiceChannel.guild.id,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });

  connection.on("stateChange", (oldState, newState) => {
    console.log(`[Voice] ${oldState.status} -> ${newState.status}`);
  });

  connection.on("error", (error) => {
    console.error("[Voice connection error]", error);
  });

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    console.log("[Voice] disconnected, attempting recovery...");

    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);

      console.log("[Voice] reconnecting...");
    } catch {
      console.log("[Voice] could not recover, destroying connection");
      destroyVoiceConnection();
    }
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 60_000);
    console.log("[Voice] ready");
    return connection;
  } catch (error) {
    console.error("[Voice ready timeout]", error);

    destroyVoiceConnection();

    throw new Error(
      "Bot could not connect to Discord voice. Check package version, firewall, VPN, router, voice region, or Discord voice compatibility."
    );
  }
}

client.once(Events.ClientReady, () => {
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`Using audio device: ${AUDIO_DEVICE}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  try {
    if (interaction.commandName === "linein") {
      const voiceChannel = interaction.member?.voice?.channel;

      if (!voiceChannel) {
        await interaction.reply({
          content: "Join a voice channel first, then run `/linein`.",
          ephemeral: true,
        });
        return;
      }

      await interaction.deferReply();

      const voiceConnection = await connectToVoiceChannel(voiceChannel);

      const audioPlayer = createPlayerIfNeeded();
      voiceConnection.subscribe(audioPlayer);

      startLineInStream();

      await interaction.editReply(
        `Streaming line-in audio to **${voiceChannel.name}**.`
      );

      return;
    }

    if (interaction.commandName === "stoplinein") {
      destroyVoiceConnection();

      await interaction.reply("Stopped line-in stream and disconnected.");
      return;
    }

    if (interaction.commandName === "linevolume") {
      const level = interaction.options.getNumber("level", true);
      currentVolume = level;

      if (currentResource?.volume) {
        currentResource.volume.setVolume(level);
      }

      await interaction.reply(`Line-in volume set to **${level}x**.`);
      return;
    }
  } catch (error) {
    console.error("[Command error]", error);

    const message = `Error: ${error.message}`;

    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(message);
    } else {
      await interaction.reply({
        content: message,
        ephemeral: true,
      });
    }
  }
});

process.on("SIGINT", () => {
  console.log("Shutting down...");
  destroyVoiceConnection();
  client.destroy();
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("Shutting down...");
  destroyVoiceConnection();
  client.destroy();
  process.exit(0);
});

client.login(DISCORD_TOKEN);
```

---

## 13. Deploy Slash Commands

Run this once:

```bash
npm run deploy
```

Expected output:

```txt
Slash commands deployed.
```

---

## 14. Start the Bot

```bash
npm start
```

Expected output:

```txt
Logged in as Line In#6094
Using audio device: Line (USB Sound Device)
```

---

## 15. Use the Bot in Discord

1. Join a voice channel
2. Type:

```txt
/linein
```

Expected terminal output:

```txt
[Voice] signalling -> connecting
[Voice] connecting -> ready
[Voice] ready
[FFmpeg] starting line-in capture: Line (USB Sound Device)
[Player] idle -> buffering
[Player] buffering -> playing
```

To stop:

```txt
/stoplinein
```

To change volume:

```txt
/linevolume level:1.0
```

Examples:

```txt
/linevolume level:0.5
/linevolume level:1.0
/linevolume level:1.5
```

---

## 16. Test Line-In Recording

If the bot joins but no audio is heard, test FFmpeg directly:

```bash
ffmpeg -f dshow -i audio="Line (USB Sound Device)" -t 5 test.wav
```

Then play:

```txt
test.wav
```

If `test.wav` has sound, your input device is working.

If `test.wav` is silent:

- Check Windows Recording Devices
- Make sure the correct USB sound device is selected
- Increase the line-in input level
- Make sure your external source is actually outputting audio
- Try another cable
- Try another USB port

---

## Recommended Windows Audio Settings

For the recording device:

```txt
Format: 2 channel, 16-bit or 24-bit, 48000 Hz
Input level: avoid clipping
Enhancements: off
Exclusive mode: optional, usually off is safer
```

Recommended source volume:

```txt
70% to 85%
```

Avoid maxing out the source volume because it can cause distortion.

---

## Troubleshooting

### Bot logs in but does not join voice

Check:

```txt
Bot has Connect permission
Bot has Speak permission
Bot can View Channel
You are already inside a voice channel
Guild ID is correct
Bot is invited to the correct server
```

---

### Bot stuck at `signalling -> connecting`

Check:

```txt
Node.js version
@discordjs/voice version
Discord voice compatibility
Windows Firewall
VPN/proxy
Voice channel region
Router/ISP UDP issues
```

Try:

```txt
Change voice region to Automatic, Singapore, Hong Kong, or Japan
Allow node.exe through Windows Firewall
Disable VPN temporarily
Test using mobile hotspot
```

---

### Bot joins but no sound

Check:

```txt
AUDIO_DEVICE is correct
FFmpeg can record from the device
Windows input level is not muted
External audio source is playing
Cable is plugged into Line-In, not Line-Out
```

Run:

```bash
ffmpeg -list_devices true -f dshow -i dummy
```

Confirm the exact device name.

Then test:

```bash
ffmpeg -f dshow -i audio="Your Exact Device Name" -t 5 test.wav
```

---

### FFmpeg says device not found

Your `.env` device name is probably wrong.

Example:

```env
AUDIO_DEVICE=Line (USB Sound Device)
```

Make sure it exactly matches the FFmpeg device list.

---

### Slash commands do not appear

Run:

```bash
npm run deploy
```

Also make sure:

```env
CLIENT_ID=your_application_id
GUILD_ID=your_server_id
```

Then restart Discord or wait a few seconds.

---

## Recommended Project Structure

```txt
discord-linein-bot/
├─ .env
├─ package.json
├─ package-lock.json
├─ deploy-commands.js
├─ index.js
└─ README.md
```

---

## Example `.env`

```env
DISCORD_TOKEN=PASTE_BOT_TOKEN_HERE
CLIENT_ID=PASTE_APPLICATION_ID_HERE
GUILD_ID=PASTE_SERVER_ID_HERE
AUDIO_DEVICE=Line (USB Sound Device)
```

---

## Security Reminder

Never upload or share your `.env` file.

Do not share:

```txt
DISCORD_TOKEN
```

If your token gets leaked:

1. Go to Discord Developer Portal
2. Open your application
3. Go to **Bot**
4. Click **Reset Token**
5. Update your `.env`

---

## License

Personal use / educational use.

Make sure you follow Discord's Terms of Service and copyright rules when streaming audio.
