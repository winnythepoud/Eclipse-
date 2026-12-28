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

        const replyText = interaction.fields.getTextInputValue('reply_message').trim();
        if (!replyText) {
            return interaction.reply({ content: 'Your reply cannot be empty.', flags: MessageFlags.Ephemeral });
        }

        if (record.userId === interaction.user.id) {
            return interaction.reply({
                content: 'You submitted this confession, so you cannot send a reply to yourself.',
                flags: MessageFlags.Ephemeral,
            });
        }

        const submitter = await client.users.fetch(record.userId).catch(() => null);
        if (!submitter) {
            return interaction.reply({
                content: 'I could not find the person who submitted this confession, so your reply was not sent.',
                flags: MessageFlags.Ephemeral,
            });
        }

        try {
            await submitter.send({
                content: [
                    `💌 **Someone replied to your anonymous confession #${number} in ${interaction.guild.name}.**`,
                    `**Reply from:** ${interaction.user.tag}`,
                    '',
                    replyText,
                ].join('\\n'),
                allowedMentions: { parse: [] },
            });
        } catch {
            return interaction.reply({
                content: 'I could not deliver your reply because the confession submitter may have direct messages disabled. Your reply was not posted publicly.',
                flags: MessageFlags.Ephemeral,
            });
        }

        return interaction.reply({
            content: `Your reply to confession #${number} was sent privately to its submitter. Only they can see it.`,
            flags: MessageFlags.Ephemeral,
        });
    },
};
