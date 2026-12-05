import { config } from '../../lib/config.ts';

export const VOCAB_FIELDS = [
  'UID',
  'Lemma',
  'LemmaDisplay',
  'LemmaAudio',
  'Sentence',
  'SentenceAudio',
  'Image',
  'TranslationHint',
  'PartOfSpeech',
  'Gender',
  'Source',
  'Notes',
];

const VOCAB_CSS = `
.card {
  font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 22px;
  text-align: center;
  color: #222;
  background: #fafafa;
}
.lemma { font-size: 30px; font-weight: 600; margin-bottom: 12px; }
.sentence { margin: 16px auto; max-width: 28em; line-height: 1.4; }
.translation { color: #777; font-size: 16px; margin-top: 12px; }
img { max-width: 320px; max-height: 320px; border-radius: 8px; }
.notes { color: #555; font-size: 15px; margin-top: 14px; }
.meta { color: #999; font-size: 13px; margin-top: 18px; }
`;

const VOCAB_TEMPLATES = [
  {
    Name: 'Recognition',
    Front: '<div>{{Image}}</div><div>{{LemmaAudio}}</div>',
    Back: `{{FrontSide}}
<hr id="answer">
<div class="lemma">{{LemmaDisplay}}</div>
<div class="sentence">{{Sentence}} {{SentenceAudio}}</div>
<div class="translation">{{TranslationHint}}</div>
<div class="notes">{{Notes}}</div>
<div class="meta">{{PartOfSpeech}}{{#Gender}} · {{Gender}}{{/Gender}} · {{Source}}</div>`,
  },
  {
    Name: 'Listening',
    Front: '<div>{{LemmaAudio}}</div>',
    Back: `{{FrontSide}}
<hr id="answer">
<div class="lemma">{{LemmaDisplay}}</div>
<div>{{Image}}</div>
<div class="sentence">{{Sentence}} {{SentenceAudio}}</div>
<div class="translation">{{TranslationHint}}</div>
<div class="notes">{{Notes}}</div>`,
  },
];

export const vocabModel = {
  modelName: config.ankiVocabModel,
  inOrderFields: VOCAB_FIELDS,
  css: VOCAB_CSS,
  isCloze: false,
  cardTemplates: VOCAB_TEMPLATES,
};

export const CLOZE_FIELDS = ['Text', 'Extra', 'Audio', 'Source'];

const CLOZE_CSS = VOCAB_CSS;

export const clozeModel = {
  modelName: config.ankiClozeModel,
  inOrderFields: CLOZE_FIELDS,
  css: CLOZE_CSS,
  isCloze: true,
  cardTemplates: [
    {
      Name: 'Cloze',
      Front: '{{cloze:Text}} {{Audio}}',
      Back: '{{cloze:Text}}<br>{{Extra}}<div class="meta">{{Source}}</div>',
    },
  ],
};
