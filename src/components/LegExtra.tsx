import type { Leg } from "../data";
import { legNote, legPhotoUrl, legPhotos } from "../legNotes";
import { openImage } from "../md";
import { t } from "../i18n";

/** The note and pictures of a transport leg, shown to everyone right under the leg (pictures open big). Renders nothing when there are none. */
export function LegExtra({ leg }: { leg: Leg }) {
  const note = legNote(leg), photos = legPhotos(leg);
  if (!note && !photos.length) return null;
  return (
    <div className="legextra">
      {note && <p className="legnote">{note}</p>}
      {photos.length > 0 && (
        <div className="legphotos">
          {photos.map((path, i) => (
            <button key={path} type="button" className="pthumb" onClick={() => openImage(legPhotoUrl(path), leg.txt)} title={t("點一下放大")}>
              <img src={legPhotoUrl(path)} alt={t("{name} 的照片 {i}", { name: leg.txt, i: i + 1 })} loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
