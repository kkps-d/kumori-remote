package sqlstore

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"testing"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
)

func TestArtworkDurabilityDeduplicationAndRejectedWrite(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	data := []byte("raster bytes")
	sum := sha256.Sum256(data)
	art := domain.Artwork{Data: data, ContentType: "image/png", Digest: hex.EncodeToString(sum[:])}
	ctx := context.Background()
	allow := func(domain.State) error { return nil }
	for _, id := range []string{"first", "second"} {
		if err := store.PutArtwork(ctx, id, art, allow); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.PutArtwork(ctx, "denied", art, func(domain.State) error { return errors.New("fenced") }); err == nil {
		t.Fatal("fenced write succeeded")
	}
	var count int
	if err := store.db.QueryRow(`SELECT count(*) FROM artwork_blobs`).Scan(&count); err != nil || count != 1 {
		t.Fatal("bytes were not deduplicated", err, count)
	}
	store.Close()
	store, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	recovered, err := store.Artwork(ctx, "first")
	if err != nil || string(recovered.Data) != string(data) {
		t.Fatal("artwork did not survive restart", err)
	}
	if _, err := store.Artwork(ctx, "denied"); err == nil {
		t.Fatal("rejected mapping persisted")
	}
}
func TestVersionTwoArtworkMigration(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.db.Exec(`DROP TABLE artwork; DROP TABLE artwork_blobs; UPDATE metadata SET value='2' WHERE id='schemaVersion'`)
	if err != nil {
		t.Fatal(err)
	}
	before, _ := store.Read(context.Background())
	store.Close()
	store, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	after, _ := store.Read(context.Background())
	if before.ServiceID != after.ServiceID {
		t.Fatal("migration replaced service identity")
	}
}
