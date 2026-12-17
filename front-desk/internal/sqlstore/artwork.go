package sqlstore

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func (s *Store) Artwork(ctx context.Context, id string) (domain.Artwork, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var artwork domain.Artwork
	err := s.db.QueryRowContext(ctx, `SELECT b.data,b.content_type,b.digest FROM artwork a JOIN artwork_blobs b ON b.digest=a.digest WHERE a.id=?`, id).Scan(&artwork.Data, &artwork.ContentType, &artwork.Digest)
	if errors.Is(err, sql.ErrNoRows) {
		err = domain.ErrArtworkNotFound
	}
	return artwork, err
}

func (s *Store) PutArtwork(ctx context.Context, id string, artwork domain.Artwork, authorize func(domain.State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	state, err := read(ctx, tx)
	if err != nil {
		return err
	}
	if err := authorize(state); err != nil {
		return err
	}
	digest := sha256.Sum256(artwork.Data)
	if hex.EncodeToString(digest[:]) != artwork.Digest {
		return fmt.Errorf("artwork digest mismatch")
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO artwork_blobs(digest,content_type,data) VALUES(?,?,?) ON CONFLICT(digest) DO NOTHING`, artwork.Digest, artwork.ContentType, artwork.Data); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO artwork(id,digest) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET digest=excluded.digest`, id, artwork.Digest); err != nil {
		return err
	}
	return tx.Commit()
}
