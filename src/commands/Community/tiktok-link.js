import { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, EmbedBuilder } from 'discord.js';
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

        // Retrieve the actual TikTok cover. TikTok's oEmbed endpoint no longer
        // consistently returns thumbnail_url, so use TikWM first and oEmbed as fallback.
        let coverImage = null;
        let coverFileName = null;
        let coverUrl = null;

        try {
            const tikwmResponse = await fetch(
                `https://www.tikwm.com/api/?url=${encodeURIComponent(tiktokURL.toString())}`,
                {
                    headers: {
                        'User-Agent': 'Mozilla/5.0',
                        'Accept': 'application/json',
                    },
                    signal: AbortSignal.timeout(15000),
                }
            );

            if (tikwmResponse.ok) {
                const tikwmData = await tikwmResponse.json();
                if (tikwmData?.code === 0 && tikwmData?.data) {
                    coverUrl =
                        tikwmData.data.cover ||
                        tikwmData.data.origin_cover ||
                        tikwmData.data.ai_dynamic_cover ||
                        null;
                }
            }
        } catch (error) {
            console.warn('[TikTok Link] TikWM cover lookup failed:', error?.message || error);
        }

        // Fallback to oEmbed in case TikWM is unavailable.
        if (!coverUrl) {
            try {
                const oEmbedResponse = await fetch(
                    `https://www.tiktok.com/oembed?url=${encodeURIComponent(tiktokURL.toString())}`,
                    {
                        headers: { 'User-Agent': 'Mozilla/5.0' },
                        signal: AbortSignal.timeout(10000),
                    }
                );

                if (oEmbedResponse.ok) {
                    const oEmbedData = await oEmbedResponse.json();
                    coverUrl = oEmbedData?.thumbnail_url || null;
                }
            } catch (error) {
                console.warn('[TikTok Link] oEmbed cover lookup failed:', error?.message || error);
            }
        }

        // Download the cover and attach it directly so Discord displays it reliably.
        if (coverUrl) {
            try {
                const imageResponse = await fetch(coverUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.tiktok.com/' },
                    signal: AbortSignal.timeout(15000),
                });

                const contentType = imageResponse.headers.get('content-type') || '';
                if (imageResponse.ok && contentType.startsWith('image/')) {
                    const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
                    if (imageBuffer.length > 0) {
                        const extension = contentType.includes('png') ? 'png' :
                            contentType.includes('webp') ? 'webp' : 'jpg';
                        coverFileName = `tiktok-cover.${extension}`;
                        coverImage = new AttachmentBuilder(imageBuffer, {
                            name: coverFileName,
                        });
                    }
                } else {
                    console.warn('[TikTok Link] Cover download returned a non-image response:', imageResponse.status, contentType);
                }
            } catch (error) {
                console.warn('[TikTok Link] Cover image download failed:', error?.message || error);
            }
        } else {
            console.warn('[TikTok Link] No cover URL was returned for:', tiktokURL.toString());
        }

        // Add a button that opens the submitted TikTok URL.
        const watchButton = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setLabel('↗ WATCH HERE')
                .setStyle(ButtonStyle.Link)
                .setURL(tiktokURL.toString())
        );

        // Build the TikTok alert embed. The notification-role ping stays
        // outside the embed because Discord does not ping roles inside embeds.
        const alertEmbed = new EmbedBuilder()
            .setColor(0xFE2C55)
            .setTitle('TIKTOK ALERT!')
            .setDescription(
                'New TikTok video from one of our Content Creators!\\n' +
                'Check it out by clicking the button below!'
            )
            .setFooter({
                text: "Stay updated with our community's content creators!",
            });

        if (coverImage && coverFileName) {
            alertEmbed.setImage(`attachment://${coverFileName}`);
        }

        await submissionChannel.send({
            content: `<@&${NOTIFICATION_ROLE_ID}>`,
            embeds: [alertEmbed],
            files: coverImage ? [coverImage] : [],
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
