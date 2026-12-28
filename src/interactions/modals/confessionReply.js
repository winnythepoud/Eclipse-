import { MessageFlags } from 'discord.js';

export default {
    name: 'confession_reply_modal',
    async execute(interaction, client, args) {
        if (!interaction.inGuild()) {
            return interaction.reply({ content: 'This can only be used in a server.', flags: MessageFlags.Ephemeral });
        }

        const number = Number(args[0]);
        if (!Number.isInteger(number) || number < 1) {
            return interaction.reply({ content: 'This confession number is invalid.', flags: MessageFlags.Ephemeral });
        }

        const key = `confessions:${interaction.guildId}`;
        const records = await client.db.get(key, []);
        const record = Array.isArray(records)
            ? records.find(item => Number(item.number) === number)
            : null;

        if (!record) {
            return interaction.reply({ content: 'That confession could not be found.', flags: MessageFlags.Ephemeral });
        }

        const channel = await client.channels.fetch(record.channelId).catch(() => null);
        if (!channel?.isTextBased() || !channel.messages?.fetch) {
            return interaction.reply({ content: 'The confession channel is unavailable.', flags: MessageFlags.Ephemeral });
        }

        const confessionMessage = await channel.messages.fetch(record.messageId).catch(() => null);
        if (!confessionMessage) {
            return interaction.reply({ content: 'The original confession message could not be found.', flags: MessageFlags.Ephemeral });
        }

        const replyText = interaction.fields.getTextInputValue('reply_message').trim();
        if (!replyText) {
            return interaction.reply({ content: 'Your reply cannot be empty.', flags: MessageFlags.Ephemeral });
        }

        await channel.send({
            content: `💬 **Reply from ${interaction.user}**\n${replyText}`,
            reply: { messageReference: confessionMessage.id, failIfNotExists: false },
            allowedMentions: { users: [interaction.user.id], parse: [] },
        });

        return interaction.reply({
            content: `Your reply to confession #${number} has been posted. Your username is visible.`,
            flags: MessageFlags.Ephemeral,
        });
    },
};
