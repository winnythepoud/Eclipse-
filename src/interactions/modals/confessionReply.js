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

        let thread = record.threadId
            ? await channel.threads.fetch(record.threadId).catch(() => null)
            : confessionMessage.thread;

        if (!thread) {
            try {
                thread = await confessionMessage.startThread({
                    name: `Confession #${number} replies`,
                    autoArchiveDuration: 1440,
                    reason: 'Create an anonymous reply thread for a confession',
                });
            } catch (error) {
                if (error?.code === 160004) {
                    thread = confessionMessage.thread
                        || await channel.threads.fetchActive().then(result =>
                            result.threads.find(item => item.id === record.threadId || item.parentId === channel.id && item.name === `Confession #${number} replies`) || null
                        ).catch(() => null);
                }
                if (!thread) throw error;
            }
        }

        if (!thread) {
            return interaction.reply({
                content: 'I could not open the confession reply thread. Please ask an administrator to check my thread permissions.',
                flags: MessageFlags.Ephemeral,
            });
        }

        await thread.send({
            content: `💬 **Anonymous reply**\n${replyText}`,
            allowedMentions: { parse: [] },
        });

        if (!record.threadId) {
            const updatedRecords = records.map(item =>
                Number(item.number) === number ? { ...item, threadId: thread.id } : item
            );
            await client.db.set(key, updatedRecords);
        }

        return interaction.reply({
            content: `Your anonymous reply has been posted in the thread for confession #${number}.`,
            flags: MessageFlags.Ephemeral,
        });
    },
};
