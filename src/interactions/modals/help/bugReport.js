import { EmbedBuilder, MessageFlags } from 'discord.js';
import { logger } from '../../../utils/logger.js';

const REPORT_GUILD_ID = '1563940945563615322';
const REPORT_CHANNEL_ID = '1586828730616250449';

export default {
    name: 'help_bug_report_modal',

    async execute(interaction, client) {
        const title = interaction.fields.getTextInputValue('bug_title').trim();
        const description = interaction.fields.getTextInputValue('bug_description').trim();
        const screenshotUrl = interaction.fields.getTextInputValue('bug_screenshot')?.trim();

        if (interaction.guildId !== REPORT_GUILD_ID) {
            await interaction.reply({
                content: 'Bug reports can only be submitted from the designated server.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        let screenshot;
        if (screenshotUrl) {
            try {
                const parsed = new URL(screenshotUrl);
                if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Invalid URL protocol');
                screenshot = parsed.toString();
            } catch {
                await interaction.reply({
                    content: 'Please provide a valid screenshot URL, or leave that field blank.',
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            const guild = await client.guilds.fetch(REPORT_GUILD_ID);
            const channel = await guild.channels.fetch(REPORT_CHANNEL_ID);

            if (!channel?.isTextBased() || !channel.send) {
                throw new Error('Configured bug report channel is unavailable or is not a text channel.');
            }

            const reportEmbed = new EmbedBuilder()
                .setColor(0xff6700)
                .setTitle(`🐛 ${title}`)
                .setDescription(description)
                .addFields(
                    {
                        name: 'Reporter',
                        value: `<@${interaction.user.id}> (\`${interaction.user.username}\` • \`${interaction.user.id}\`)`,
                        inline: false,
                    },
                    {
                        name: 'Date and time reported',
                        value: `<t:${Math.floor(Date.now() / 1000)}:F>`,
                        inline: false,
                    },
                )
                .setTimestamp();

            if (screenshot) {
                reportEmbed.addFields({ name: 'Screenshot', value: screenshot, inline: false });
                reportEmbed.setImage(screenshot);
            }

            await channel.send({
                embeds: [reportEmbed],
                allowedMentions: { parse: [], users: [interaction.user.id] },
            });

            await interaction.editReply({
                content: '✅ Your bug report has been sent to the development team. Thank you!',
            });
        } catch (error) {
            logger.error('Failed to forward bug report', {
                guildId: REPORT_GUILD_ID,
                channelId: REPORT_CHANNEL_ID,
                userId: interaction.user.id,
                error: error?.message,
            });

            await interaction.editReply({
                content: '❌ I could not send your bug report. Please contact a server administrator.',
            });
        }
    },
};
