import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  ApplicationIntegrationType,
} from "discord.js";
import sharp from "sharp";
import http from "node:http";
import {
  recordAvatarChange,
  getUserAvatarHistory,
  renderAvatarHistoryCard,
} from "./avatar-history.js";
import { renderProfileCard } from "./profile-card.js";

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
  new SlashCommandBuilder()
    .setName("avatar-history")
    .setDescription("Kullanıcının avatar geçmişi kartını gösterir")
    .addUserOption((opt) =>
      opt
        .setName("kullanici")
        .setDescription("@etiket ile seç (boşsa kendin)")
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("kullanici_id")
        .setDescription("Alternatif: kullanıcı ID veya <@ID>")
        .setRequired(false)
    )
    .setContexts(CONTEXTS)
    .setIntegrationTypes(INTEGRATION_TYPES),
  new SlashCommandBuilder()
    .setName("profile-card")
    .setDescription("Kullanıcının profil vitrini kartını PNG olarak oluşturur")
    .addUserOption((opt) =>
      opt
        .setName("kullanici")
        .setDescription("@etiket ile seç (boşsa kendin)")
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("kullanici_id")
        .setDescription("Alternatif: kullanıcı ID veya <@ID>")
        .setRequired(false)
    )
    .setContexts(CONTEXTS)
    .setIntegrationTypes(INTEGRATION_TYPES),
].map((c) => c.toJSON());

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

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

async function buildAvatarHistoryPayload(targetId) {
  const user = await client.users.fetch(targetId, { force: true });
  const currentUrl = user.displayAvatarURL({ size: 512, extension: "png" });
  const history = await getUserAvatarHistory(user.id);

  const png = await renderAvatarHistoryCard({
    username: user.username,
    userId: user.id,
    currentAvatarUrl: currentUrl,
    historyEntries: history,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`avhist:dl:${user.id}`)
      .setLabel("Görselleri İndir")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`avhist:refresh:${user.id}`)
      .setLabel("Yenile")
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: `**@${user.username}** · ID: \`${user.id}\``,
    files: [
      new AttachmentBuilder(png, { name: `avatar-history-${user.id}.png` }),
    ],
    components: [row],
  };
}

client.on("interactionCreate", async (interaction) => {
  if (interaction.isButton() && interaction.customId.startsWith("avhist:")) {
    const [, action, targetId] = interaction.customId.split(":");

    if (action === "refresh") {
      await interaction.deferUpdate();
      try {
        const payload = await buildAvatarHistoryPayload(targetId);
        await interaction.editReply(payload);
      } catch {
        await interaction.followUp({
          content: "Geçmiş yenilenemedi.",
          ephemeral: true,
        });
      }
      return;
    }

    if (action === "dl") {
      const history = await getUserAvatarHistory(targetId);
      if (!history.length) {
        return interaction.reply({
          content: "Bu kullanıcı için kayıtlı geçmiş avatar bulunmuyor.",
          ephemeral: true,
        });
      }
      const links = history
        .slice(0, 5)
        .map((item, i) => `#${i + 1}: ${item.url}`)
        .join("\n");
      return interaction.reply({
        content: `Kayıtlı avatar bağlantıları:\n${links}`,
        ephemeral: true,
      });
    }
  }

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

  if (interaction.commandName === "avatar-history") {
    const userId = resolveTargetUserId(interaction);
    if (!userId) {
      return interaction.reply({
        content: "Geçerli bir kullanıcı seç veya ID gir.",
        ephemeral: true,
      });
    }
    await interaction.deferReply();
    try {
      const payload = await buildAvatarHistoryPayload(userId);
      await interaction.editReply(payload);
    } catch {
      await interaction.editReply("Kullanıcı bulunamadı.");
    }
  }

  if (interaction.commandName === "profile-card") {
    const userId = resolveTargetUserId(interaction);
    if (!userId) {
      return interaction.reply({
        content: "Geçerli bir kullanıcı seç veya 17-20 haneli kullanıcı ID'si gir.",
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    try {
      const user = await client.users.fetch(userId, { force: true });
      const member = await fetchMemberIfAvailable(interaction, userId);
      const buffer = await renderProfileCard({ user, member });

      await interaction.editReply({
        files: [new AttachmentBuilder(buffer, { name: `profile-${user.id}.png` })],
      });
    } catch {
      await interaction.editReply("Profil kartı oluşturulurken hata oluştu.");
    }
  }
});

client.on("userUpdate", async (oldUser, newUser) => {
  const oldUrl = oldUser.displayAvatarURL({ size: 512, extension: "png" });
  const newUrl = newUser.displayAvatarURL({ size: 512, extension: "png" });
  if (oldUrl !== newUrl) {
    await recordAvatarChange(newUser.id, oldUrl, Date.now());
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
