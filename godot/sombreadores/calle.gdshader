shader_type spatial;
render_mode cull_back, diffuse_burley;
// Calles de Moguer: asfalto, adoquín, losas con cuadros rojos (calle Andalucía) y mosaico de ondas (Reyes Católicos), con bordillo y acera
uniform sampler2DArray suelo_color : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray suelo_normal : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float mojado = 0.0;
varying vec3 mundo;
varying vec3 nm;
varying flat int que;
varying float dist_cam;
float azar(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(azar(i), azar(i + vec2(1, 0)), f.x), mix(azar(i + vec2(0, 1)), azar(i + vec2(1, 1)), f.x), f.y); }
void vertex() { mundo = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; nm = NORMAL; que = int(round(COLOR.a * 51.0)); dist_cam = distance(CAMERA_POSITION_WORLD, mundo); }
void fragment() {
	int zona = que / 10, tipo = que - zona * 10; float lat = UV.x, s = UV.y, semi = COLOR.r * 8.0, medio = ruido(mundo.xz * 0.5), macro = ruido(mundo.xz * 0.06), f = 1.0 - smoothstep(25.0, 90.0, dist_cam);
	vec3 n = normalize(nm); vec3 c; vec4 q; float r = 0.85, liso = 0.0; vec2 p = mundo.xz;
	int k = zona == 2 ? 5 : zona == 1 ? 1 : tipo == 0 ? 3 : tipo == 1 ? 4 : 1; float es = k == 4 ? 0.42 : k == 5 ? 0.40 : 0.30;
	if (tipo >= 2) { k = 1; es = 0.4; }
	if (k == 4 || k == 5) p = vec2(lat, s); // aparejado con la calle
	c = texture(suelo_color, vec3(p * es, float(k))).rgb; q = texture(suelo_normal, vec3(p * es, float(k)));
	c = mix(c, texture(suelo_color, vec3(p.yx * es * 0.19, float(k))).rgb, 0.35 * (1.0 - f));
	float g = dot(c, vec3(0.3, 0.6, 0.1));
	if (k == 3) c = mix(vec3(g), c, 0.3) * 1.5;
	else if (k == 4) c = mix(vec3(g), c, 0.35) * vec3(0.86, 0.84, 0.82);
	else if (k == 5) c = c * 1.45;
	else c = vec3(g / 0.09) * vec3(0.36, 0.34, 0.31);
	if (tipo == 2) { // losa clara de 40 cm; cada 5,2 m un cuadro granate de 3,6 con su cuadradito macizo
		vec2 l = vec2(lat, s) / 0.40, a = abs(fract(l) - 0.5), w = fwidth(l); float junta = smoothstep(0.5 - 0.02 - max(w.x, w.y), 0.5 - 0.005, max(a.x, a.y)) * f;
		vec2 u = vec2(lat, mod(s, 5.2) - 2.6); float m = max(abs(u.x), abs(u.y)); float rojo = (step(m, 1.8) - step(m, 1.4)) + step(m, 0.4);
		vec3 base = vec3(0.36, 0.325, 0.28) * mix(0.90, 1.08, azar(mod(floor(l), 251.0))); c = mix(base, vec3(0.105, 0.042, 0.036) * mix(0.85, 1.15, azar(mod(floor(l), 251.0) + 9.0)), clamp(rojo, 0.0, 1.0)) * (g / 0.09) ; c *= 1.0 - junta * 0.55; r = 0.6; liso = 0.6;
	} else if (tipo == 3) { // mosaico portugués: ondas negras sobre blanco
		float o = sin(s * 3.0 + 0.9 * sin(lat * 1.9)) , aa = fwidth(o) + 0.02; vec2 l = vec2(lat, s) / 0.055; float ch = mix(0.92, mix(0.72, 1.1, azar(mod(floor(l), 251.0))), 1.0 - smoothstep(6.0, 22.0, dist_cam));
		float orla = smoothstep(semi - 0.55, semi - 0.5, abs(lat)); c = mix(vec3(0.38, 0.36, 0.325), vec3(0.075, 0.075, 0.08), max(smoothstep(0.35 - aa, 0.35 + aa, o) * (1.0 - orla), orla * step(abs(lat), semi - 0.3))) * ch * (g / 0.09); r = 0.6; liso = 0.6;
	}
	if (zona == 0) {
		float rod = (abs(lat) - 0.8) / 0.35; rod = exp(-rod * rod); c *= 1.0 - rod * 0.10; r -= rod * 0.1;
		if (tipo == 0) { // remiendos, y alguna goma que se quedó
			vec2 z = vec2(lat * 0.33, s * 0.09); float re = step(0.86, azar(floor(z) + 3.0)) * step(abs(fract(z.x) - 0.5), 0.4) * step(abs(fract(z.y) - 0.5), 0.36); c *= 1.0 - re * 0.32;
		}
		float cu = smoothstep(semi - 0.5, semi, abs(lat)); c = mix(c, c * vec3(0.72, 0.68, 0.62), cu * 0.7 * float(tipo < 2)); // suciedad junto al bordillo
		float t = s / 37.0; vec2 h = vec2(lat - 0.35, (fract(t) - 0.5) * 37.0); float d = length(h); // tapas de registro
		if (d < 0.40) { float an = smoothstep(0.31, 0.33, d); float di = step(0.5, fract(h.x * 9.0)) * step(0.5, fract(h.y * 9.0)); c = mix(vec3(0.07, 0.065, 0.06) * (1.0 + di * 0.6 * f), vec3(0.14), an); r = 0.5; METALLIC = 0.4 * (1.0 - an); liso = 1.0; }
	} else if (zona == 1) { float j = smoothstep(0.03, 0.0, abs(fract(s) - 0.5)); c *= 1.15 * (1.0 - j * 0.5 * f); }
	else if (tipo < 2) c *= vec3(1.05, 1.0, 0.93);
	c *= mix(0.84, 1.12, macro) * mix(0.93, 1.06, medio);
	vec2 d = (q.rg * 2.0 - 1.0) * f * (1.0 - liso); vec3 nw = normalize(n + vec3(d.x, 0.0, -d.y) * 0.8 * step(0.5, n.y));
	SPECULAR = 0.25;
	if (mojado > 0.0) { float ch = smoothstep(0.62, 0.76, ruido(mundo.xz * 0.35 + 3.0) + (1.0 - q.a) * 0.06) * step(0.5, n.y) * smoothstep(0.55, 0.9, mojado); c *= mix(1.0, 0.5, mojado) * (1.0 - ch * 0.4); r = mix(mix(r, 0.32, mojado), 0.05, ch); nw = normalize(mix(nw, n, ch * 0.96)); SPECULAR = mix(0.25, 0.5, mojado); }
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz); ALBEDO = c; ROUGHNESS = r; AO = mix(1.0, q.a, 0.6); AO_LIGHT_AFFECT = 0.2;
}
