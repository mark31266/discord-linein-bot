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
  AudioPlayerStatus,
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
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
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

    // Windows DirectShow input
    "-f",
    "dshow",

    // Helps with live audio stability
    "-rtbufsize",
    "512M",
    "-thread_queue_size",
    "1024",

    // Your Windows line-in device from .env
    "-i",
    `audio=${AUDIO_DEVICE}`,

    // Audio only
    "-vn",

    // Discord-friendly raw PCM
    "-ac",
    "2",
    "-ar",
    "48000",
    "-sample_fmt",
    "s16",

    // Smooth live resampling
    "-af",
    "aresample=async=1:first_pts=0",

    // Send raw PCM to stdout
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

    // Bot does not need to listen
    selfDeaf: true,

    // Bot must not be muted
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
      "Bot could not connect to Discord voice. This is usually package version, firewall, VPN, router, or voice-region related.",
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
        `Streaming line-in audio to **${voiceChannel.name}**.`,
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
