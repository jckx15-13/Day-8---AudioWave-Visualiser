const file = document.getElementById("file");
const audio = document.getElementById("audio");
const record = document.getElementById("play");
const sensitivity = document.getElementById("sensitivity");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

file.onchange = () => {
    const song = file.files[0];
    if (!song) return;

    audio.pause();
    // Changing the source can cancel the browser's pending pause event.
    updatePlayer();
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.src = URL.createObjectURL(song);
    loadArtwork(song);
};

// Clicking the vinyl works just like the player's play button.
record.onclick = async () => {
    if (!audio.src || audio.error) return file.click();
    if (!audio.paused) return audio.pause();
    try {
        await audio.play();
    } catch (error) {
        if (error.name !== "AbortError" && !audio.error) {
            document.getElementById("status").textContent = "Try pressing Play on the audio controls.";
        }
    }
};

audio.onerror = () => {
    updatePlayer();
    clearArtwork();
    document.getElementById("status").textContent = "This audio file can't be played. Choose another file.";
};

audio.ontimeupdate = () => {
    const progress = audio.currentTime / (audio.duration || 1);
    record.parentElement.style.setProperty("--angle", (55 + 14 * progress) + "deg");
};

sensitivity.oninput = () => {
    document.getElementById("sensitivityValue").value = sensitivity.value + "%";
    updatePlayer();
};

// Both the native controls and the vinyl use these same audio events.
let audioContext, analyzer, data;
audio.onplay = () => {
    if (!audioContext) {
        audioContext = new AudioContext();
        const source = audioContext.createMediaElementSource(audio);
        analyzer = audioContext.createAnalyser();
        analyzer.fftSize = 2048;
        analyzer.smoothingTimeConstant = 0.55;
        data = new Uint8Array(analyzer.frequencyBinCount);
        source.connect(analyzer);
        analyzer.connect(audioContext.destination);
    }
    audioContext.resume();
};

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let frame;

function updatePlayer() {
    const playing = !audio.paused && !audio.ended && !audio.error;
    document.body.classList.toggle("playing", playing);
    record.ariaLabel = playing ? "Pause" : "Play";
    cancelAnimationFrame(frame);
    if (playing && analyzer && !reducedMotion.matches && sensitivity.valueAsNumber > 0) {
        frame = requestAnimationFrame(draw);
    } else {
        levels.fill(0);
        paintRings(0);
    }
}

audio.onplaying = updatePlayer;
audio.onpause = updatePlayer;
audio.onended = updatePlayer;
reducedMotion.onchange = updatePlayer;

// Draw three curved lines around the vinyl.
const colors = ["#62ddbd66", "#a2efd2aa", "#ffe1ae"];
const levels = new Float32Array(64);

function draw(time) {
    analyzer.getByteFrequencyData(data);

    // Each point covers a whole band of frequencies. Keep bass bands narrow.
    let start = 1;
    for (let i = 0; i < levels.length; i++) {
        const fraction = (i + 1) / levels.length;
        const end = Math.max(start + 1, Math.round(data.length * fraction ** 2));
        let peak = 0;
        for (let bin = start; bin < end; bin++) {
            peak = Math.max(peak, data[bin]);
        }
        // Jump on the beat, then ease back toward the record.
        const target = peak / 255;
        const speed = target > levels[i] ? 0.65 : 0.22;
        levels[i] += (target - levels[i]) * speed;
        start = end;
    }

    paintRings(time / 1000);
    frame = requestAnimationFrame(draw);
}

function paintRings(time) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    colors.forEach((color, layer) => drawRing(color, layer, time));
}

function drawRing(color, layer, time) {
    const center = canvas.width / 2;
    const gain = sensitivity.valueAsNumber / 100;
    const points = [];

    for (let i = 0; i < levels.length; i++) {
        const angle = i * 2 * Math.PI / levels.length;
        const wave = Math.sin(5 * angle + time + layer) + Math.cos(3 * angle - time * 1.5);
        const power = Math.min(1, levels[i] * gain);
        // Start closer to the vinyl so loud beats have more room to expand.
        const rest = 416 - layer * 5 + wave * 2;
        const amplitude = 62 + layer * 5 + wave * 7;
        const radius = rest + power * amplitude;
        points.push({
            x: center + radius * Math.cos(angle),
            y: center + radius * Math.sin(angle)
        });
    }

    // Joining midpoints keeps the ring round, even on a loud beat.
    const previous = points.at(-1);
    ctx.beginPath();
    ctx.moveTo((previous.x + points[0].x) / 2, (previous.y + points[0].y) / 2);
    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        const next = points[(i + 1) % points.length];
        ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 + layer;
    ctx.stroke();
}

updatePlayer();
