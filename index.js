import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  InteractionContextType,
  ApplicationIntegrationType,
} from "discord.js";
import sharp from "sharp";
import http from "node:http";

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const EMBED_COLOR = 0xffffff;

const CONTEXTS = [
  InteractionContextType.Guild,
  InteractionContextType.BotDM,
  InteractionContextType.PrivateChannel,
];

const INTEGRATION_TYPES = [
  ApplicationIntegrationType.GuildInstall,
  ApplicationIntegrationType.UserInstall,
];

function addProfileOptions(builder, label) {
  return builder
    .addUserOption((opt) =>
      opt
        .setName("kullanici")
        .setDescription(`@etiket ile seç (boşsa ID veya kendi ${label})`)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("kullanici_id")
        .setDescription(`Discord kullanıcı ID'si veya <@ID> (boşsa kendi ${label})`)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("kaynak")
        .setDescription("Öncelikli görsel kaynağı")
        .setRequired(false)
        .addChoices(
          { name: "Otomatik (Sunucu varsa sunucu, yoksa genel)", value: "auto" },
          { name: "Sunucu içi profil", value: "guild" },
          { name: "Genel profil", value: "global" }
        )
    )
    .setContexts(CONTEXTS)
    .setIntegrationTypes(INTEGRATION_TYPES);
}

const commands = [
  addProfileOptions(
    new SlashCommandBuilder()
      .setName("pp")
      .setDescription("Kullanıcı veya ID ile profil fotoğrafını getirir"),
    "profilin"
  ),
  addProfileOptions(
    new SlashCommandBuilder()
      .setName("banner")
      .setDescription("Kullanıcı veya ID ile profil banner'ını getirir"),
    "banner'ın"
  ),
  new SlashCommandBuilder()
    .setName("gif")
    .setDescription("Seçilen görseli GIF'e çevirip istediğin isimle gönderir")
    .addAttachmentOption((opt) =>
      opt
        .setName("gorsel")
        .setDescription("GIF'e dönüştürülecek görsel")
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName("dosya_adi")
        .setDescription("GIF dosya adı (uzantısız, örn: ozel_gif)")
        .setRequired(true)
    )
    .setContexts(CONTEXTS)
    .setIntegrationTypes(INTEGRATION_TYPES),
].map((c) => c.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once("clientReady", async () => {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log(`${client.user.tag} aktif; DM ve sunucu içi komutlar yüklendi.`);
});

function sanitizeFileName(name) {
  return (
    name
      .trim()
      .replace(/\.gif$/i, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 64) || "cikti"
  );
}

function resolveTargetUserId(interaction) {
  const pickedUser = interaction.options.getUser("kullanici");
  if (pickedUser?.id) return pickedUser.id;

  const rawId = interaction.options.getString("kullanici_id")?.trim();
  if (!rawId) return interaction.user.id;

  const mentionMatch = rawId.match(/^<@!?(\d{17,20})>$/);
  if (mentionMatch) return mentionMatch[1];

  const digitsMatch = rawId.match(/^(\d{17,20})$/);
  return digitsMatch ? digitsMatch[1] : null;
}

async function fetchMemberIfAvailable(interaction, userId) {
  if (!interaction.guild) return null;
  try {
    return await interaction.guild.members.fetch(userId);
  } catch {
    return null;
  }
}

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "pp") {
    const userId = resolveTargetUserId(interaction);
    if (!userId) {
      return interaction.reply({
        content: "Geçerli bir kullanıcı seç veya 17-20 haneli kullanıcı ID'si gir.",
        ephemeral: true,
      });
    }

    const source = interaction.options.getString("kaynak") ?? "auto";
    await interaction.deferReply();

    try {
      const user = await client.users.fetch(userId, { force: true });
      const member = await fetchMemberIfAvailable(interaction, userId);

      const globalUrl = user.displayAvatarURL({ size: 1024, extension: "png" });
      const guildUrl = member?.avatarURL({ size: 1024, extension: "png" }) ?? null;

      let avatarUrl = globalUrl;

      if (source === "guild") {
        if (!guildUrl) {
          return interaction.editReply(
            `**${user.tag}** kullanıcısının bu sunucuda özel profil fotoğrafı yok.`
          );
        }
        avatarUrl = guildUrl;
      } else if (source === "auto" && guildUrl) {
        avatarUrl = guildUrl;
      }

      const embed = new EmbedBuilder()
        .setTitle(`${user.tag} — ID:${user.id}`)
        .setImage(avatarUrl)
        .setColor(EMBED_COLOR);

      await interaction.editReply({ embeds: [embed] });
    } catch {
      await interaction.editReply("Kullanıcı bulunamadı veya ID geçersiz.");
    }
  }

  if (interaction.commandName === "banner") {
    const userId = resolveTargetUserId(interaction);
    if (!userId) {
      return interaction.reply({
        content: "Geçerli bir kullanıcı seç veya 17-20 haneli kullanıcı ID'si gir.",
        ephemeral: true,
      });
    }

    const source = interaction.options.getString("kaynak") ?? "auto";
    await interaction.deferReply();

    try {
      const user = await client.users.fetch(userId, { force: true });
      const member = await fetchMemberIfAvailable(interaction, userId);

      const globalBanner = user.bannerURL({ size: 1024, extension: "png" });
      const guildBanner = member?.bannerURL({ size: 1024, extension: "png" }) ?? null;

      let bannerUrl = globalBanner;

      if (source === "guild") {
        if (!guildBanner) {
          return interaction.editReply(
            `**${user.tag}** kullanıcısının bu sunucuda özel banner'ı yok.`
          );
        }
        bannerUrl = guildBanner;
      } else if (source === "auto" && guildBanner) {
        bannerUrl = guildBanner;
      }

      if (!bannerUrl) {
        return interaction.editReply(
          `**${user.tag}** kullanıcısının banner'ı bulunmuyor.`
        );
      }

      const embed = new EmbedBuilder()
        .setTitle(`${user.tag} — ID:${user.id}`)
        .setImage(bannerUrl)
        .setColor(EMBED_COLOR);

      await interaction.editReply({ embeds: [embed] });
    } catch {
      await interaction.editReply("Kullanıcı bulunamadı veya ID geçersiz.");
    }
  }

  if (interaction.commandName === "gif") {
    const attachment = interaction.options.getAttachment("gorsel", true);
    const rawName = interaction.options.getString("dosya_adi", true);

    if (!attachment.contentType?.startsWith("image/")) {
      return interaction.reply({
        content: "Lütfen geçerli bir görsel dosyası seç.",
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    try {
      const res = await fetch(attachment.url);
      if (!res.ok) throw new Error("Görsel indirilemedi");
      const inputBuffer = Buffer.from(await res.arrayBuffer());

      const gifBuffer = await sharp(inputBuffer, { animated: true })
        .gif({ loop: 0 })
        .toBuffer();

      const fileName = `${sanitizeFileName(rawName)}.gif`;
      const file = new AttachmentBuilder(gifBuffer, { name: fileName });

      await interaction.editReply({
        content: `Hazır: \`${fileName}\``,
        files: [file],
      });
    } catch {
      await interaction.editReply("Görsel GIF formatına çevrilirken hata oluştu.");
    }
  }
});

client.login(TOKEN);

const PORT = process.env.PORT || 3000;

http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bot aktif");
  })
  .listen(PORT, () => {
    console.log(`HTTP sunucusu ${PORT} portunda çalışıyor.`);
  });
