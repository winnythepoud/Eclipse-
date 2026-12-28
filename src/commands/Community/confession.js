import {
    SlashCommandBuilder,
    ChannelType,
    EmbedBuilder,
    MessageFlags,
    PermissionFlagsBits,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} from 'discord.js';
import { defineSlashCommand } from '../../utils/commandPipeline.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

const COOLDOWN_MS = 60_000;
const cooldowns = new Map();

// Private staff-server destination for confession submission records.
const CONFESSION_LOG_GUILD_ID = '1561059480932847746';
const CONFESSION_LOG_CHANNEL_ID = '1587141953609535536';

function isAdministrator(interaction) {
    return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) === true;
}

function confessionKey(guildId) {
    return `confessions:${guildId}`;
}

async function readConfessions(client, guildId) {
    const records = await client.db.get(confessionKey(guildId), []);
    return Array.isArray(records) ? records : [];
}

async function saveConfessions(client, guildId, records) {
    const saved = await client.db.set(confessionKey(guildId), records);
    if (!saved) throw new Error('Could not save confession records.');
}

export default defineSlashCommand({
    data: new SlashCommandBuilder()
        .setName('confession')
        .setDescription('Submit and manage anonymous server confessions')
        .addSubcommand(sub => sub
            .setName('submit')
            .setDescription('Submit an anonymous confession')
            .addStringOption(option => option
                .setName('message')
                .setDescription('Write your confession')
                .setRequired(true)
                .setMinLength(1)
                .setMaxLength(1800)))
        .addSubcommand(sub => sub
            .setName('setup')
            .setDescription('Set the channel where confessions are posted')
            .addChannelOption(option => option
                .setName('channel')
                .setDescription('The public confession channel')
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(true)))
        .addSubcommand(sub => sub
            .setName('settings')
            .setDescription('View confession system settings'))
        .addSubcommand(sub => sub
            .setName('enable')
            .setDescription('Enable confession submissions'))
        .addSubcommand(sub => sub
            .setName('disable')
            .setDescription('Disable confession submissions'))
        .addSubcommand(sub => sub
            .setName('delete')
            .setDescription('Delete a confession')
            .addIntegerOption(option => option
                .setName('number')
                .setDescription('Confession number')
                .setRequired(true)
                .setMinValue(1)))
        .addSubcommand(sub => sub
            .setName('delete-all')
            .setDescription('Delete all confession posts and their discussion threads')
            .addBooleanOption(option => option
                .setName('confirm')
                .setDescription('Confirm permanent deletion of all confessions')
                .setRequired(true))),

    category: 'Community',

    async execute(interaction, config, client) {
        if (!interaction.inGuild()) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'This command can only be used inside a server.',
            });
        }

        const subcommand = interaction.options.getSubcommand();
        const adminOnly = ['setup', 'settings', 'enable', 'disable', 'delete', 'delete-all'];

        if (adminOnly.includes(subcommand) && !isAdministrator(interaction)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'Only server administrators can use this confession management command.',
            });
        }

        const guildConfig = await getGuildConfig(client, interaction.guildId);
        const confessionConfig = guildConfig.confession || {
            enabled: false,
            channelId: null,
            nextNumber: 1,
        };

        if (subcommand === 'setup') {
            const channel = interaction.options.getChannel('channel', true);
            if (!channel?.isTextBased() || !channel.send) {
                return replyUserError(interaction, {
                    type: ErrorTypes.USER_INPUT,
                    message: 'Please select a text channel where the bot can send messages.',
                });
            }

            // Lock thread chatting for members. Anonymous replies are sent by the bot
            // through the Reply button, so members do not need Send Messages in Threads.
            try {
                await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
                    SendMessagesInThreads: false,
                }, { reason: 'Keep confession replies anonymous; members must use the bot Reply button.' });

                const botMember = interaction.guild.members.me
                    || await interaction.guild.members.fetchMe();
                await channel.permissionOverwrites.edit(botMember, {
                    SendMessagesInThreads: true,
                    ViewChannel: true,
                }, { reason: 'Allow the confession bot to post anonymous thread replies.' });
            } catch (error) {
                return replyUserError(interaction, {
                    type: ErrorTypes.PERMISSION,
                    message: 'I could not lock thread chatting. Please give me Manage Channels permission, then run /confession setup again.',
                });
            }

            await updateGuildConfig(client, interaction.guildId, {
                confession: { ...confessionConfig, channelId: channel.id, enabled: true },
            });
            return interaction.reply({
                content: `Confession channel set to ${channel}. Submissions are enabled, and normal member messages in confession threads are disabled. Members must use the 💬 Reply button for anonymous replies.`,
                flags: MessageFlags.Ephemeral,
            });
        }

        if (subcommand === 'settings') {
            const channelText = confessionConfig.channelId
                ? `<#${confessionConfig.channelId}>`
                : 'Not configured';
            return interaction.reply({
                content: [
                    '**Confession Settings**',
                    `Channel: ${channelText}`,
                    `Status: ${confessionConfig.enabled ? 'Enabled' : 'Disabled'}`,
                    `Next confession number: #${confessionConfig.nextNumber || 1}`,
                    'Submitter identities are stored privately and can be viewed by administrators.',
                ].join('\\n'),
                flags: MessageFlags.Ephemeral,
            });
        }

        if (subcommand === 'enable' || subcommand === 'disable') {
            if (subcommand === 'enable' && !confessionConfig.channelId) {
                return replyUserError(interaction, {
                    type: ErrorTypes.CONFIGURATION,
                    message: 'Set a confession channel first using `/confession setup`.',
                });
            }
            await updateGuildConfig(client, interaction.guildId, {
                confession: { ...confessionConfig, enabled: subcommand === 'enable' },
            });
            return interaction.reply({
                content: `Confession submissions have been ${subcommand === 'enable' ? 'enabled' : 'disabled'}.`,
                flags: MessageFlags.Ephemeral,
            });
        }

        if (subcommand === 'delete-all') {
            const confirmed = interaction.options.getBoolean('confirm', true);
            if (!confirmed) {
                return interaction.reply({
                    content: 'No confessions were deleted. Run /confession delete-all again with confirm: True to proceed.',
                    flags: MessageFlags.Ephemeral,
                });
            }

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const records = await readConfessions(client, interaction.guildId);
            let deletedPosts = 0;
            let deletedThreads = 0;
            let failed = 0;

            for (const record of records) {
                const channel = await client.channels.fetch(record.channelId).catch(() => null);
                if (!channel) {
                    failed++;
                    continue;
                }

                if (record.threadId) {
                    const thread = await channel.threads?.fetch(record.threadId).catch(() => null);
                    if (thread) {
                        try {
                            await thread.delete('Administrator deleted all confessions');
                            deletedThreads++;
                        } catch {
                            failed++;
                        }
                    }
                }

                const posted = channel.messages?.fetch
                    ? await channel.messages.fetch(record.messageId).catch(() => null)
                    : null;
                if (posted) {
                    try {
                        await posted.delete();
                        deletedPosts++;
                    } catch {
                        failed++;
                    }
                }
            }

            await saveConfessions(client, interaction.guildId, []);
            await updateGuildConfig(client, interaction.guildId, {
                confession: { ...confessionConfig, nextNumber: 1 },
            });
            return interaction.editReply({
                content: `All stored confession records have been cleared. Deleted **${deletedPosts}** confession posts and **${deletedThreads}** discussion threads. The confession numbering has been reset to **#1**.${failed ? ` ${failed} item(s) could not be deleted; check the bot's channel permissions.` : ''}`,
            });
        }
        if (subcommand === 'submit') {
            if (!confessionConfig.enabled || !confessionConfig.channelId) {
                return replyUserError(interaction, {
                    type: ErrorTypes.CONFIGURATION,
                    message: 'The confession system is not currently configured or enabled.',
                });
            }

            const previous = cooldowns.get(`${interaction.guildId}:${interaction.user.id}`) || 0;
            const remaining = previous + COOLDOWN_MS - Date.now();
            if (remaining > 0) {
                return replyUserError(interaction, {
                    type: ErrorTypes.RATE_LIMIT,
                    message: `Please wait ${Math.ceil(remaining / 1000)} seconds before submitting another confession.`,
                });
            }

            // The saved channel may have been deleted or become inaccessible.
            const channel = await client.channels.fetch(confessionConfig.channelId).catch(() => null);
            if (!channel?.isTextBased() || !channel.send) {
                return replyUserError(interaction, {
                    type: ErrorTypes.CONFIGURATION,
                    message: 'The configured confession channel no longer exists or I cannot access it. Please ask an administrator to run `/confession setup` and select a valid channel.',
                });
            }

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const records = await readConfessions(client, interaction.guildId);
            const number = Number(confessionConfig.nextNumber) || 1;
            const message = interaction.options.getString('message', true).trim();
            if (!message) {
                return interaction.editReply({ content: 'Your confession cannot be empty.' });
            }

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

            // Give each confession its own public discussion thread.
            let threadId = null;
            try {
                const thread = await posted.startThread({
                    name: `Confession #${number} Discussion`,
                    autoArchiveDuration: 1440,
                    reason: 'Create a discussion thread for a new confession',
                });
                threadId = thread.id;
            } catch (error) {
                // Keep the confession submission successful even if thread creation is unavailable.
                // Thread creation may fail if the bot lacks Create Public Threads permission.
            }

            records.push({
                number,
                userId: interaction.user.id,
                channelId: channel.id,
                messageId: posted.id,
                threadId,
                createdAt: new Date().toISOString(),
            });
            await saveConfessions(client, interaction.guildId, records.slice(-5000));
            await updateGuildConfig(client, interaction.guildId, {
                confession: { ...confessionConfig, nextNumber: number + 1 },
            });
            cooldowns.set(`${interaction.guildId}:${interaction.user.id}`, Date.now());

            // Forward a plain-text private staff record. This avoids requiring Embed Links
            // and uses the bot's global channel cache/fetch path first.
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
                            `**Confession:**`,
                            safeMessage,
                            '',
                            `**Submitted by:** ${safeUserTag}`,
                            `**Discord User ID:** ${interaction.user.id}`,
                            `**Source Server:** ${safeGuildName} (${interaction.guildId})`,
                            `**Submitted at:** <t:${Math.floor(Date.now() / 1000)}:F>`,
                            '-# For authorized staff only.',
                        ].join('\n'),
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
                    content: `Your confession **#${number}** was posted publicly, but the private staff record could not be delivered. Please contact a server administrator.\n\n**Delivery error:** \`${errorMessage.replace(/\`/g, "'")}\`${errorCode}`,
                });
            }

            return interaction.editReply({
                content: `Your confession **#${number}** has been submitted anonymously, and its private staff record was delivered successfully.`,
            });
        }

        const number = interaction.options.getInteger('number', true);
        const records = await readConfessions(client, interaction.guildId);
        const record = records.find(item => Number(item.number) === number);

        if (subcommand === 'delete') {
            if (!record) {
                return interaction.reply({
                    content: `Confession #${number} was not found.`,
                    flags: MessageFlags.Ephemeral,
                });
            }
            const channel = await client.channels.fetch(record.channelId).catch(() => null);
            const posted = channel?.messages?.fetch
                ? await channel.messages.fetch(record.messageId).catch(() => null)
                : null;
            if (posted) await posted.delete().catch(() => null);
            await saveConfessions(
                client,
                interaction.guildId,
                records.filter(item => Number(item.number) !== number),
            );
            return interaction.reply({
                content: `Confession #${number} has been deleted and its stored submitter record removed.`,
                flags: MessageFlags.Ephemeral,
            });
        }
    },
});
