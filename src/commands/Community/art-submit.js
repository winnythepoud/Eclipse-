import {
    SlashCommandBuilder,
    EmbedBuilder,
    MessageFlags,
    ChannelType,
} from 'discord.js';
import { defineSlashCommand } from '../../utils/commandPipeline.js';
import { replyUserError, ErrorTypes, createError } from '../../utils/errorHandler.js';

export default defineSlashCommand({
    data: new SlashCommandBuilder()
        .setName('art-submit')
        .setDescription('Submit your artwork to the community')
        .addStringOption(option => option
            .setName('title')
            .setDescription('Give your artwork a title')
            .setRequired(true)
            .setMaxLength(100))
        .addAttachmentOption(option => option
            .setName('artwork')
            .setDescription('Upload the image of your artwork')
            .setRequired(true))
        .addStringOption(option => option
            .setName('description')
            .setDescription('Tell everyone a little about your artwork')
            .setRequired(false)
            .setMaxLength(1000))
        .addChannelOption(option => option
            .setName('channel')
            .setDescription('Where to post the artwork (defaults to this channel)')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)),

    category: 'Community',

    async execute(interaction) {
        if (!interaction.inGuild()) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'This command can only be used inside a server.',
            });
        }

        const title = interaction.options.getString('title', true).trim();
        const artwork = interaction.options.getAttachment('artwork', true);
        const description = interaction.options.getString('description')?.trim();
        const targetChannel = interaction.options.getChannel('channel') || interaction.channel;

        const isImage = artwork.contentType?.startsWith('image/') ||
            /\.(png|jpe?g|gif|webp|bmp)$/i.test(artwork.name || '');

        if (!isImage) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'Please upload an image file (PNG, JPG, GIF, or WEBP) as your artwork.',
            });
        }

        if (!targetChannel?.isTextBased() || typeof targetChannel.send !== 'function') {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'Please choose a valid text channel for the art submission.',
            });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const submissionEmbed = new EmbedBuilder()
            .setColor(0xFF6700)
            .setTitle('🎨 ART SUBMISSION')
            .addFields(
                { name: 'Artwork Title', value: title },
                { name: 'Submitted By', value: `${interaction.user}` },
                { name: 'Submission Date', value: `<t:${Math.floor(Date.now() / 1000)}:F>` },
            )
            .setImage(artwork.url)
            .setFooter({ text: 'TPNP Art Submission System • Keep creating!' })
            .setTimestamp();

        if (description) {
            submissionEmbed.addFields({
                name: 'Description',
                value: description,
            });
        }

        try {
            await targetChannel.send({
                embeds: [submissionEmbed],
                allowedMentions: { parse: [] },
            });
        } catch (error) {
            throw createError(
                `Failed to post art submission: ${error?.message || error}`,
                ErrorTypes.CONFIGURATION,
                'I could not post your artwork. Please check that I have permission to send messages and embed links in that channel.',
            );
        }

        return interaction.editReply({
            content: `Your artwork **${title}** has been submitted successfully in ${targetChannel}!`,
        });
    },
});
