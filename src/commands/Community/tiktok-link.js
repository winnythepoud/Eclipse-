import { SlashCommandBuilder, MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { defineSlashCommand } from '../../utils/commandPipeline.js';
import { replyUserError, ErrorTypes, createError } from '../../utils/errorHandler.js';

// ============================================================
// TIKTOK COMMAND SETTINGS
// Change these IDs here if you move the command to another server
// or change the roles/channel.
// ============================================================

// Only members with this role can submit TikTok links.
const ALLOWED_ROLE_ID = '1565934790480240761';

// This role will be mentioned whenever someone submits a TikTok.
const NOTIFICATION_ROLE_ID = '1565001686571950230';

// TikTok submissions will be posted in this channel.
const SUBMISSION_CHANNEL_ID = '1563940947169910998';

// Accepted TikTok domains (including TikTok's common short-link domains).
const ALLOWED_TIKTOK_HOSTS = new Set([
    'tiktok.com',
    'www.tiktok.com',
    'm.tiktok.com',
    'vm.tiktok.com',
    'vt.tiktok.com',
]);

export default defineSlashCommand({
    data: new SlashCommandBuilder()
        .setName('tiktok-link')
        .setDescription('Submit a TikTok video link')
        .addStringOption(option =>
            option
                .setName('link')
                .setDescription('Paste the TikTok video URL')
                .setRequired(true)
        ),

    // The command loader also derives this from the Community folder.
    category: 'Community',

    async execute(interaction, config, client) {
        // This command is only available inside a Discord server.
        if (!interaction.inGuild()) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'This command can only be used inside a server.',
            });
        }

        // Fetch the full GuildMember so the role check uses the member role cache.
        const member = await interaction.guild.members.fetch(interaction.user.id);

        // Reject anyone who does not have the allowed submission role.
        if (!member.roles.cache.has(ALLOWED_ROLE_ID)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: 'You do not have the required role to submit TikTok links.',
            });
        }

        // Read and validate the required TikTok URL.
        const submittedLink = interaction.options.getString('link', true).trim();

        let tiktokURL;
        try {
            tiktokURL = new URL(submittedLink);
        } catch {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'Please provide a valid TikTok URL.',
            });
        }

        // Require HTTPS and an approved TikTok domain; this blocks unrelated links.
        if (
            tiktokURL.protocol !== 'https:' ||
            !ALLOWED_TIKTOK_HOSTS.has(tiktokURL.hostname.toLowerCase())
        ) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'Only valid HTTPS TikTok links are accepted.',
            });
        }

        // Acknowledge privately while the bot sends the public notification.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        // Get the configured submission channel.
        const submissionChannel = await client.channels.fetch(SUBMISSION_CHANNEL_ID);

        // Fail clearly if the channel is missing or cannot receive messages.
        if (!submissionChannel?.isTextBased() || typeof submissionChannel.send !== 'function') {
            throw createError(
                'The configured TikTok submission channel is missing or is not a text channel.',
                ErrorTypes.CONFIGURATION,
                'The TikTok submission channel is not available. Please contact a server administrator.'
            );
        }

        // Use the submitting member's Discord username as the creator label.
        const creatorUsername = interaction.user.username;

        // Build the orange TikTok social alert embed.
        const submissionEmbed = new EmbedBuilder()
            .setColor('#F28C28')
            .setTitle('TIKTOK SOCIAL ALERT')
            .setDescription(
                `New TikTok from **@${creatorUsername}**!\\n\\n` +
                `New TikTok video by **${creatorUsername}**. Check it out using the link below.\\n\\n` +
                `🔗 **TikTok Video Link:**\\n${tiktokURL.toString()}\\n\\n` +
                '━━━━━━━━━━━━━━━━━━━━━━━━━━━━'
            )
            .setFooter({ text: "Stay updated with our community's content creators!" })
            .setTimestamp();

        // Add a clickable link button that opens the submitted TikTok URL.
        const watchButton = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setLabel('WATCH HERE')
                .setStyle(ButtonStyle.Link)
                .setURL(tiktokURL.toString())
        );

        // Keep the notification role ping visible above the embed.
        await submissionChannel.send({
            content: `<@&${NOTIFICATION_ROLE_ID}>`,
            embeds: [submissionEmbed],
            components: [watchButton],
            allowedMentions: {
                parse: [],
                roles: [NOTIFICATION_ROLE_ID],
            },
        });

        // Confirm privately to the member; the public post is already in the channel.
        await interaction.editReply({
            content: 'Your TikTok link has been submitted successfully!',
        });
    },
});
