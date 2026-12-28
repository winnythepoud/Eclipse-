import {
  ModalBuilder,
  ActionRowBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} from 'discord.js';

export const confessionSubmitButton = {
  name: 'confession_submit',
  async execute(interaction) {
    const modal = new ModalBuilder()
      .setCustomId('confession_submit_modal')
      .setTitle('Submit an Anonymous Confession');

    const confessionInput = new TextInputBuilder()
      .setCustomId('confession_message')
      .setLabel('Your confession • Keep it respectful')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Bad behavior or explicit text may result in a warning and loss of confession access.')
      .setMinLength(1)
      .setMaxLength(1800)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(confessionInput),
    );

    return interaction.showModal(modal);
  },
};

export const confessionRevealButton = {
  name: 'confession_reveal',
  async execute(interaction) {
    return interaction.reply({
      content: "IT'S A PRANK, KAYA NGA ANONYMOUS CONFESSION EH",
      flags: MessageFlags.Ephemeral,
    });
  },
};

export default [confessionSubmitButton, confessionRevealButton];
