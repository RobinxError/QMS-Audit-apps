import { FactorySettings, UserAccount } from '../types/audit';

// Official system-wide application name
export const APP_NAME = 'Total QMS Audit Management';

// Neutral empty logo default (no factory-specific branding)
export const DEFAULT_FACTORY_LOGO_SVG = '';

// Empty dynamic factory profile template — every user configures their own factory profile
export const DEFAULT_FACTORY_SETTINGS: FactorySettings = {
  factoryName: '',
  companyName: '',
  factoryLogo: '',
  factoryAddress: '',
  contactPerson: '',
  contactEmail: '',
  contactPhone: '',
  department: '',
  additionalInfo: '',
  registrationNumber: '',
  taxIdOrTin: '',
  website: '',
  headOfQMS: '',
  generalManager: '',
  tagline: '',
  establishedYear: '',
  totalWorkforce: '',
  isoCertifications: 'ISO 9001:2015',
  demoModeEnabled: false,
  updatedAt: '',
};

// No hardcoded factory users
export const INITIAL_DEMO_USERS: UserAccount[] = [];
