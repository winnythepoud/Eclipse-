import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { defineSlashCommand } from '../../utils/commandPipeline.js';

const ALLOWED_ROLE_ID = '1587150851594653727';

function confessionKey(guildId) {
    return `confessions:${guildId}`;
}

export default defineSlashCommand({
    data: new SlashCommandBuilder()
        .setName('confess-user')
        .setDescription('Privately identify who submitted a confession')
        .addIntegerOption(option => option
            .setName('number')
            .setDescription('The confession number to look up')
            .setRequired(true)
            .setMinValue(1)),

    category: 'Community',

    async execute(interaction, config, client) {
        if (!interaction.inGuild()) {
            return interaction.reply({
                content: 'This command can only be used inside a server.',
                flags: MessageFlags.Ephemeral,
            });
        }

        const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        if (!member?.roles?.cache?.has(ALLOWED_ROLE_ID)) {
            return interaction.reply({
                content: 'You do not have permission to use this command.',
                flags: MessageFlags.Ephemeral,
            });
        }

        const number = interaction.options.getInteger('number', true);
        const stored = await client.db.get(confessionKey(interaction.guildId), []);
        const records = Array.isArray(stored) ? stored : [];
        const record = records.find(item => Number(item.number) === number);

        if (!record) {
            return interaction.reply({
                content: `Confession #${number} was not found in this server's records.`,
                flags: MessageFlags.Ephemeral,
            });
        }

        return interaction.reply({
            content: [
                `🔒 **Confession #${number} — Submitter Information**`,
                `**User:** <@${record.userId}>`,
                `**Discord User ID:** ${record.userId}`,
                record.createdAt ? `**Submitted at:** <t:${Math.floor(new Date(record.createdAt).getTime() / 1000)}:F>` : null,
                '',
                '-# This information is visible only to you.',
            ].filter(Boolean).join('\\n'),
            allowedMentions: { parse: [] },
            flags: MessageFlags.Ephemeral,
        });
    },
});
