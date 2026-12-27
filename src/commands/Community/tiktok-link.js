import { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } from 'discord.js';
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

        // Use the submitting member's Discord username in the announcement.
        const creatorUsername = interaction.user.username;

        // Try to retrieve the TikTok video's cover image through TikTok's oEmbed endpoint.
        // If TikTok does not provide a cover, the announcement still sends normally.
        let coverImage = null;
        try {
            const oEmbedResponse = await fetch(
                `https://www.tiktok.com/oembed?url=${encodeURIComponent(tiktokURL.toString())}`
            );

            if (oEmbedResponse.ok) {
                const oEmbedData = await oEmbedResponse.json();
                if (typeof oEmbedData.thumbnail_url === 'string') {
                    const imageResponse = await fetch(oEmbedData.thumbnail_url);
                    if (imageResponse.ok) {
                        const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
                        coverImage = new AttachmentBuilder(imageBuffer, { name: 'tiktok-cover.jpg' });
                    }
                }
            }
        } catch (error) {
            // Cover retrieval is optional; do not block the TikTok announcement.
            // Ignore cover retrieval errors and continue without the optional image.
        }

        // Add a button that opens the submitted TikTok URL.
        const watchButton = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setLabel('↗ WATCH HERE')
                .setStyle(ButtonStyle.Link)
                .setURL(tiktokURL.toString())
        );

        // Send a plain-text announcement with spacing, real pings, and the optional cover image.
        await submissionChannel.send({
            content:
                `# TIKTOK ALERT!\n\n<@&${NOTIFICATION_ROLE_ID}>\n\n` +
                `New TikTok video from <@${interaction.user.id}>. Check it out by clicking the button below!\n\n` +
                `-# Stay updated with our community's content creators!`,
            files: coverImage ? [coverImage] : [],
            components: [watchButton],
            allowedMentions: {
                parse: [],
                roles: [NOTIFICATION_ROLE_ID],
                users: [interaction.user.id],
            },
        });

        // Confirm privately to the member; the public post is already in the channel.
        await interaction.editReply({
            content: 'Your TikTok link has been submitted successfully!',
        });
    },
});
