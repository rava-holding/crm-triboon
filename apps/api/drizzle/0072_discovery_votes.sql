CREATE TABLE discovery_votes (
  request_id integer NOT NULL REFERENCES barter_requests(id) ON DELETE CASCADE,
  candidate_id integer NOT NULL REFERENCES discovery_candidates(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject text NOT NULL,
  domain text NOT NULL,
  score integer NOT NULL,
  vote smallint NOT NULL CHECK (vote IN (-1, 1)),
  reason text,
  voted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(request_id, candidate_id, user_id)
);--> statement-breakpoint
CREATE INDEX discovery_votes_subject_idx ON discovery_votes(subject, domain, user_id, voted_at DESC);
