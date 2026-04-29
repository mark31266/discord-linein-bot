import "dotenv/config";
import { Client, GatewayIntentBits, Events } from "discord.js";
import {
  joinVoiceChannel,
  getVoiceConnection,
  VoiceConnectionStatus,
  entersState,
  generateDependencyReport,
} from "@discordjs/voice";

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

console.log(generateDependencyReport());

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user.tag}`);

  const guildId = process.env.GUILD_ID;
  const channelId = process.env.VOICE_CHANNEL_ID;

  if (!guildId) throw new Error("Missing GUILD_ID in .env");
  if (!channelId) throw new Error("Missing VOICE_CHANNEL_ID in .env");

  const guild = await client.guilds.fetch(guildId);
  const channel = await guild.channels.fetch(channelId);

  if (!channel) {
    throw new Error("Voice channel not found");
  }

  const oldConnection = getVoiceConnection(guildId);
  if (oldConnection) oldConnection.destroy();

  console.log(`Trying to join: ${channel.name}`);

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });

  connection.on("stateChange", (oldState, newState) => {
    console.log(`[Voice] ${oldState.status} -> ${newState.status}`);
  });

  connection.on("error", (error) => {
    console.error("[Voice error]", error);
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 60_000);
    console.log("✅ Voice connection READY. Discord voice works.");
  } catch (error) {
    console.error("❌ Voice connection failed:", error);
    connection.destroy();
  }
});

client.login(process.env.DISCORD_TOKEN);
