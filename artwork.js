const online = document.getElementById("online");
const statusLine = document.getElementById("status");
const root = document.documentElement;
let coverURL, current, search;
let nextRequest = 0;


function showCover(url) {
    root.style.setProperty("--album-cover", 'url("' + url + '")');
}

function clearArtwork() {
    search?.abort();
    current = null;
    if (coverURL) URL.revokeObjectURL(coverURL);
    coverURL = null;
    root.style.removeProperty("--album-cover");
    statusLine.textContent = "";
}

async function loadArtwork(song) {
    clearArtwork();
    const name = song.name.replace(/\.[^.]+$/, "").replace(/_/g, " ")
        .replace(/^\d{1,2}[. -]+/, "").replace(/\s*[[(](official|lyrics?|audio|video|hd).*$/i, "").trim();
    const parts = name.split(/\s+[-–—]\s+/);
    const track = {
        title: parts.at(-1),
        artist: parts.length === 2 ? parts[0] : ""
    };
    current = track;

    try {
        const { common } = await musicMetadata.parseBlob(song);
        if (track !== current) return;

        track.artist = common.artist || track.artist;
        track.title = common.title || track.title;
        const picture = musicMetadata.selectCover(common.picture);
        if (picture) {
            coverURL = URL.createObjectURL(new Blob([picture.data], {type:picture.format}));
            const image = new Image();
            image.src = coverURL;
            await image.decode();
            if (track !== current) return;
            showCover(coverURL);
            track.embedded = true;
        }
    } catch {
        if (track !== current) return;
    }
    track.ready = true;
    findArtwork();
}

online.onchange = findArtwork;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const clean = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

async function findArtwork() {
    search?.abort();
    const track = current;
    if (!track?.ready || track.embedded) return;
    root.style.removeProperty("--album-cover");
    statusLine.textContent = "";
    if (!online.checked) return;
    search = new AbortController();
    const signal = search.signal;
    const title = clean(track.title);
    const artist = clean(track.artist);
    if (!title) return;
    statusLine.textContent = "Searching for artwork…";
    try {
        const candidates = await searchMusicBrainz(title, artist, signal);
        for (const path of candidates) {
            if (signal.aborted) return;
            const image = new Image();
            image.referrerPolicy = "no-referrer";
            image.src = "https://coverartarchive.org/" + path + "/front-250";
            const loaded = await Promise.race([image.decode().then(() => true, () => false), wait(6000)]);
            if (signal.aborted) return;
            if (loaded) {
                showCover(image.src);
                statusLine.textContent = "Online artwork · " + [track.artist, track.title].filter(Boolean).join(" — ");
                return;
            }
        }
        if (!signal.aborted) statusLine.textContent = "No matching cover found. Try a filename like Artist - Title.mp3.";
    } catch {
        if (!signal.aborted) statusLine.textContent = "Artwork search unavailable. Switch it off and on to retry.";
    }
}

// MusicBrainz can temporarily limit requests. Wait before retrying.
async function searchMusicBrainz(title, artist, signal) {
    const query = 'recording:"' + title + '"' + (artist ? ' AND artist:"' + artist + '"' : "");
    const params = new URLSearchParams({query, fmt:"json", limit:"14"});
    let response;
    for (let attempt = 0; attempt < 4; attempt++) {
        await wait(Math.max(0, nextRequest - Date.now()));
        signal.throwIfAborted();
        nextRequest = Date.now() + 1200;

        response = await fetch("https://musicbrainz.org/ws/2/recording/?" + params, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
        });
        if (![429,503].includes(response.status)) break;
        if (attempt < 3) await wait(1500 * (attempt + 1));
    }
    if (!response.ok) throw new Error("Lookup unavailable");
    const {recordings} = await response.json();
    const matches = recordings.filter(item => clean(item.title) === title &&
        (!artist || item["artist-credit"].some(person => clean(person.name) === artist)));
    const releases = matches.flatMap(item => item.releases || [])
        .filter(r => r.status === "Official")
        .sort((a,b) => (a.date || "9999").localeCompare(b.date || "9999"));
    const groups = [...new Set(releases.map(r => r["release-group"]?.id).filter(Boolean))];
    const candidates = [
        ...groups.slice(0, 2).map(id => "release-group/" + id),
        ...releases.slice(0, 2).map(r => "release/" + r.id)
    ];
    return candidates;
}
