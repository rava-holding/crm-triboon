export interface ExtractedContacts {
  phones: string[];
  emails: string[];
  socials: { platform: string; url: string }[];
  subpages: string[];
}