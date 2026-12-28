import {
  EmbedBuilder,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';
import { getGuildConfig, updateGuildConfig } from '../../../services/config/guildConfig.js';

const COOLDOWN_MS = 60_000;
const cooldowns = new Map();

function confessionKey(guildId) {
  return `confessions:${guildId}`;
}

export default {
  name: 'confession_submit_modal',
  async execute(interaction, client) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Confessions can only be submitted inside a server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const guildConfig = await getGuildConfig(client, interaction.guildId);
    const confessionConfig = guildConfig.confession || {
      enabled: false,
      channelId: null,
      nextNumber: 1,
    };

    if (!confessionConfig.enabled || !confessionConfig.channelId) {
      return interaction.reply({
        content: 'The confession system is not currently configured or enabled.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const cooldownKey = `${interaction.guildId}:${interaction.user.id}`;
    const previous = cooldowns.get(cooldownKey) || 0;
    const remaining = previous + COOLDOWN_MS - Date.now();
    if (remaining > 0) {
      return interaction.reply({
        content: `Please wait ${Math.ceil(remaining / 1000)} seconds before submitting another confession.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    const message = interaction.fields.getTextInputValue('confession_message').trim();
    if (!message) {
      return interaction.reply({
        content: 'Your confession cannot be empty.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const channel = await client.channels.fetch(confessionConfig.channelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.send) {
      return interaction.reply({
        content: 'The configured confession channel is unavailable. Please contact an administrator.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const records = await client.db.get(confessionKey(interaction.guildId), []);
    const savedRecords = Array.isArray(records) ? records : [];
    const number = Number(confessionConfig.nextNumber) || 1;

    const embed = new EmbedBuilder()
      .setColor(0xFF6700)
      .setTitle(`💌 Anonymous Confession #${number}`)
      .setDescription(message)
      .setFooter({ text: 'TPNP Confession System • Stay kind and respectful.' })
      .setTimestamp();

    const actions = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('confession_submit')
        .setLabel('Submit a Confession')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('💌'),
      new ButtonBuilder()
        .setCustomId('confession_reveal')
        .setLabel('REVEAL?')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('👀'),
      new ButtonBuilder()
        .setCustomId(`confession_reply:${number}`)
        .setLabel('Reply')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('💬'),
    );

    const posted = await channel.send({
      embeds: [embed],
      components: [actions],
      allowedMentions: { parse: [] },
    });

    let threadId = null;
    try {
      const thread = await posted.startThread({
        name: `Confession #${number} Discussion`,
        autoArchiveDuration: 1440,
        reason: 'Create a discussion thread for a new confession',
      });
      threadId = thread.id;
    } catch (error) {
      // Keep the confession posted; the Reply button can attempt thread creation later.
    }

    savedRecords.push({
      number,
      userId: interaction.user.id,
      channelId: channel.id,
      messageId: posted.id,
      threadId,
      createdAt: new Date().toISOString(),
    });

    const saved = await client.db.set(confessionKey(interaction.guildId), savedRecords.slice(-5000));
    if (!saved) throw new Error('Could not save confession records.');

    await updateGuildConfig(client, interaction.guildId, {
      confession: { ...confessionConfig, nextNumber: number + 1 },
    });

    cooldowns.set(cooldownKey, Date.now());

    // Mirror every modal/button submission to the private staff confession-record channel.
    const CONFESSION_LOG_GUILD_ID = '1561059480932847746';
    const CONFESSION_LOG_CHANNEL_ID = '1587141953609535536';
    let logSent = false;
    let lastLogError = null;

    for (let attempt = 1; attempt <= 3 && !logSent; attempt++) {
      try {
        let logChannel = client.channels.cache.get(CONFESSION_LOG_CHANNEL_ID)
          || await client.channels.fetch(CONFESSION_LOG_CHANNEL_ID).catch(() => null);

        if (!logChannel) {
          const staffGuild = await client.guilds.fetch(CONFESSION_LOG_GUILD_ID);
          logChannel = await staffGuild.channels.fetch(CONFESSION_LOG_CHANNEL_ID);
        }

        if (!logChannel || logChannel.guildId !== CONFESSION_LOG_GUILD_ID || !logChannel.isTextBased() || !logChannel.send) {
          throw new Error(`Private log channel unavailable or invalid. Channel found: ${Boolean(logChannel)}; guild: ${logChannel?.guildId ?? 'none'}; expected guild: ${CONFESSION_LOG_GUILD_ID}`);
        }

        const safeMessage = message.replace(/@/g, '@​');
        const safeUserTag = interaction.user.tag.replace(/@/g, '@​');
        const safeGuildName = interaction.guild.name.replace(/@/g, '@​');

        await logChannel.send({
          content: [
            `🔒 **CONFIDENTIAL — CONFESSION #${number}**`,
            '**Confession:**',
            safeMessage,
            '',
            `**Submitted by:** ${safeUserTag}`,
            `**Discord User ID:** ${interaction.user.id}`,
            `**Source Server:** ${safeGuildName} (${interaction.guildId})`,
            `**Submitted at:** <t:${Math.floor(Date.now() / 1000)}:F>`,
            '-# For authorized staff only.',
          ].join('\\n'),
          allowedMentions: { parse: [] },
        });
        logSent = true;
      } catch (logError) {
        lastLogError = logError;
        console.error(`[Confession] Private staff record attempt ${attempt}/3 failed:`, logError?.stack || logError);
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1500));
      }
    }

    if (!logSent) {
      const errorCode = lastLogError?.code ? ` (Discord code: ${lastLogError.code})` : '';
      const errorMessage = String(lastLogError?.message || lastLogError || 'Unknown delivery error').slice(0, 700);
      console.error('[Confession] PRIVATE STAFF RECORD DELIVERY FAILED after 3 attempts.', lastLogError?.stack || lastLogError);
      return interaction.editReply({
        content: `Your confession **#${number}** was posted publicly, but the private staff record could not be delivered. Please contact a server administrator.\\n\\n**Delivery error:** \`${errorMessage.replace(/\`/g, "'")}\`${errorCode}`,
      });
    }

    return interaction.editReply({
      content: `Your confession **#${number}** has been submitted anonymously, and its private staff record was delivered successfully.`,
    });
  },
};
