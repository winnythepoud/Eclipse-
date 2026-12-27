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

        // Gradient banner image using the requested yellow-to-red-orange colors.
        const watchBanner = new AttachmentBuilder(
            Buffer.from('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', 'base64'),
            { name: 'watch-here-gradient.png' }
        );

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
            files: [...(coverImage ? [coverImage] : []), watchBanner],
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
