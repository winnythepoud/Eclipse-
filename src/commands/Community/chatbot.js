import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { defineSlashCommand } from '../../utils/commandPipeline.js';
import { setConfigValue } from '../../services/config/guildConfig.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';

export default defineSlashCommand({
    data: new SlashCommandBuilder()
        .setName('chatbot')
        .setDescription('Configure the AI community chat channel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub => sub
            .setName('setup')
            .setDescription('Set the channel where the AI chatbot responds')
            .addChannelOption(option => option
                .setName('channel')
                .setDescription('The dedicated AI chat channel')
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(true)))
        .addSubcommand(sub => sub
            .setName('disable')
            .setDescription('Disable AI chatbot replies in this server')),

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

        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'setup') {
            const channel = interaction.options.getChannel('channel', true);
            await setConfigValue(interaction.client, interaction.guild.id, 'aiChatChannelId', channel.id);
            return interaction.reply({
                content: `AI conversations are now enabled in ${channel}. Members can chat normally without mentioning the bot.`,
                flags: MessageFlags.Ephemeral,
            });
        }

        await setConfigValue(interaction.client, interaction.guild.id, 'aiChatChannelId', null);
        return interaction.reply({
            content: 'AI chatbot replies have been disabled for this server.',
            flags: MessageFlags.Ephemeral,
        });
    },
});
