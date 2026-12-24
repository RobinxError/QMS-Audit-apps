
export interface ProhibitedTerm {
  term: string;
  category: 'Industry' | 'Quality' | 'Compliance' | 'AI-Slop';
  reason: string;
  suggestedAlternative?: string;
}

export const PROHIBITED_TERMS: ProhibitedTerm[] = [
  // Social Compliance / Industry Prohibited
  {
    term: 'unauthorized subcontracting',
    category: 'Compliance',
    reason: 'Zero-tolerance violation. Use precise phrasing or report through emergency escalation.',
    suggestedAlternative: 'production transfer without prior approval'
  },
  {
    term: 'child labor',
    category: 'Compliance',
    reason: 'Critical violation. Ensure documentation of age verification process is attached.',
  },
  {
    term: 'forced labor',
    category: 'Compliance',
    reason: 'Critical violation. Specify evidence of movement restrictions or debt bondage.',
  },
  {
    term: 'bribery',
    category: 'Compliance',
    reason: 'Integrity violation. Use standard reporting protocols for ethical breaches.',
  },
  
  // AI Slop / Vague Language
  {
    term: 'it is important to note',
    category: 'AI-Slop',
    reason: 'Filler phrase often associated with AI-generated text. Be direct.',
    suggestedAlternative: 'Note:'
  },
  {
    term: 'delve',
    category: 'AI-Slop',
    reason: 'Overused AI term. Use specific audit verbs.',
    suggestedAlternative: 'investigate, examine, review'
  },
  {
    term: 'tapestry',
    category: 'AI-Slop',
    reason: 'Metaphorical language is not suitable for technical audit reports.',
    suggestedAlternative: 'process, sequence, collection'
  },
  {
    term: 'leverage',
    category: 'Quality',
    reason: 'Jargon. Specify the actual tool or process used.',
    suggestedAlternative: 'utilize, use, implement'
  },
  {
    term: 'synergy',
    category: 'Quality',
    reason: 'Vague business jargon. Describe the specific departmental coordination.',
  },

  // General Audit Quality
  {
    term: 'everything is okay',
    category: 'Quality',
    reason: 'Too vague for a professional audit. Describe specific compliant conditions.',
    suggestedAlternative: 'Compliant with [Standard Name]'
  },
  {
    term: 'seems fine',
    category: 'Quality',
    reason: 'Subjective and lacks professional objectivity.',
    suggestedAlternative: 'Verified against specification'
  }
];
