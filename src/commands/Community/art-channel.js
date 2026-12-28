import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { defineSlashCommand } from '../../utils/commandPipeline.js';
import { setConfigValue } from '../../services/config/guildConfig.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

export default defineSlashCommand({
    data: new SlashCommandBuilder()
        .setName('art-channel')
        .setDescription('Set the channel where artwork submissions are posted')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addChannelOption(option => option
            .setName('channel')
            .setDescription('The channel for art submissions')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)),

    category: 'Community',

    async execute(interaction) {
        if (!interaction.inGuild()) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'This command can only be used inside a server.',
            });
        }

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return replyUserError(interaction, {
                type: ErrorTypes.USER_INPUT,
                message: 'You need the Manage Server permission to use this command.',
            });
        }

        const channel = interaction.options.getChannel('channel', true);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        await setConfigValue(
            interaction.client,
            interaction.guild.id,
            'artSubmissionChannelId',
            channel.id,
        );

        return interaction.editReply({
            content: `Art submissions will now be posted in ${channel}.`,
        });
    },
});
