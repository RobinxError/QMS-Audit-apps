
import { PROHIBITED_TERMS, ProhibitedTerm } from '../data/prohibitedTerms';

export interface ValidationResult {
  hasProhibitedTerms: boolean;
  detectedTerms: ProhibitedTerm[];
}

/**
 * Checks a string for prohibited terms defined in the prohibitedTerms data file.
 * Returns an object indicating if any terms were found and which ones.
 */
export const checkProhibitedTerms = (text: string): ValidationResult => {
  if (!text) return { hasProhibitedTerms: false, detectedTerms: [] };

  const normalizedText = text.toLowerCase();
  const detectedTerms: ProhibitedTerm[] = [];

  PROHIBITED_TERMS.forEach((item) => {
    // Simple inclusion check. For more complex cases, Regex could be used.
    if (normalizedText.includes(item.term.toLowerCase())) {
      detectedTerms.push(item);
    }
  });

  return {
    hasProhibitedTerms: detectedTerms.length > 0,
    detectedTerms,
  };
};

/**
 * Formats a list of detected terms into a user-friendly warning message.
 */
export const formatValidationWarning = (result: ValidationResult): string | null => {
  if (!result.hasProhibitedTerms) return null;

  const termNames = result.detectedTerms.map(t => `"${t.term}"`).join(', ');
  return `Warning: Detected restricted or vague terms: ${termNames}. Please use professional audit terminology.`;
};
