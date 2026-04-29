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
    .setDescription(
      "Start streaming the PC line-in audio to your voice channel",
    ),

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
        .setMaxValue(2),
    ),
].map((command) => command.toJSON());

const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), {
  body: commands,
});

console.log("Slash commands deployed.");
