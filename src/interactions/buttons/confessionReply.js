import { ModalBuilder, ActionRowBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';

export default {
    name: 'confession_reply',
    async execute(interaction, client, args) {
        const number = Number(args[0]);
        if (!Number.isInteger(number) || number < 1) {
            return interaction.reply({ content: 'This confession number is invalid.', ephemeral: true });
        }

        const modal = new ModalBuilder()
            .setCustomId(`confession_reply_modal:${number}`)
            .setTitle(`Reply to Confession #${number}`);

        const replyInput = new TextInputBuilder()
            .setCustomId('reply_message')
            .setLabel('Your reply')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Write a respectful reply...')
            .setMinLength(1)
            .setMaxLength(1800)
            .setRequired(true);

        modal.addComponents(new ActionRowBuilder().addComponents(replyInput));
        await interaction.showModal(modal);
    },
};
