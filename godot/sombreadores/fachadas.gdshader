shader_type spatial;
render_mode cull_back, diffuse_burley;
// Fachadas de Moguer: el color va en el vértice y el material en su alfa; uv en metros (v = altura sobre la acera)
uniform sampler2DArray color_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray normal_tex : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float mojado = 0.0;
uniform bool detalle = true;
varying vec3 mundo;
varying vec3 nm;
varying flat int mat;
varying float dist_cam;
float azar(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(azar(i), azar(i + vec2(1, 0)), f.x), mix(azar(i + vec2(0, 1)), azar(i + vec2(1, 1)), f.x), f.y); }
void vertex() { mundo = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; nm = NORMAL; mat = int(round(COLOR.a * 51.0)); dist_cam = distance(CAMERA_POSITION_WORLD, mundo); }
void fragment() {
	// capa, escala, cuánto manda la foto, su brillo medio, relieve, aspereza: por material
	const int capa[12] = {0, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 5};
	const float esc[12] = {0.45, 0.9, 0.62, 0.5, 0.5, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.4};
	const float foto[12] = {0.32, 0.55, 0.75, 0.8, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.3};
	const float medio[12] = {0.16, 0.16, 0.20, 0.10, 0.18, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.13};
	const float relieve[12] = {0.35, 0.6, 1.0, 1.0, 0.6, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0};
	const float aspero[12] = {0.92, 0.62, 0.85, 0.9, 0.7, 0.5, 0.06, 0.6, 0.65, 0.5, 0.95, 0.95};
	vec3 n = normalize(nm), t = abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), n)), b = cross(n, t);
	vec3 c = COLOR.rgb; float r = aspero[mat], f = 1.0 - smoothstep(18.0, 60.0, dist_cam); vec2 d = vec2(0.0); SPECULAR = 0.3;
	c = pow(max(c, vec3(0.0)), vec3(2.2)) * 0.84; c = mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, 0.80); // vienen en sRGB, y las fotos exageran los ocres
	if (foto[mat] > 0.0) {
		vec2 p = UV * esc[mat]; if (mat == 1) p = p.yx; if (mat == 2) p.y *= 0.8;
		vec3 q = texture(color_tex, vec3(p, float(capa[mat]))).rgb; float l = dot(q, vec3(0.3, 0.6, 0.1));
		if (mat == 0) c *= mix(1.0, l / medio[mat], foto[mat]);
		else c = mix(c, mix(c * l, q * c * 1.6, mat == 2 || mat == 3 ? 0.55 : 0.0) / medio[mat], foto[mat]);
		if (detalle) d = (texture(normal_tex, vec3(p, float(capa[mat]))).rg * 2.0 - 1.0) * relieve[mat] * f;
		if (mat == 1) d = d.yx;
	}
	if (mat == 0) { // cal: manos distintas, churretes bajo las cornisas y salpicadura junto a la acera
		float m = ruido(mundo.xz * 0.35 + mundo.y * 0.5), chor = ruido(vec2(UV.x * 5.0, UV.y * 0.35));
		c *= mix(0.93, 1.03, m) * mix(1.0, 0.90, smoothstep(0.62, 0.9, chor) * smoothstep(1.5, 5.0, UV.y));
		c = mix(c, c * vec3(0.66, 0.60, 0.52), (1.0 - smoothstep(0.0, 0.55 + 0.5 * m, UV.y)) * 0.55);
	} else if (mat == 7) { float l = fract(UV.y * 18.0); d.y = (l - 0.5) * 0.9 * f; c *= mix(1.0, smoothstep(0.0, 0.22, l) * 0.35 + 0.72, f); }
	else if (mat == 9) { float l = fract(UV.x * 7.0); d.x = (step(0.5, l) - 0.5) * 0.5 * smoothstep(0.5, 0.35, abs(fract(l * 2.0) - 0.5)) * f; c *= mix(1.0, 0.8 + 0.2 * smoothstep(0.0, 0.12, l), f); }
	else if (mat == 6) { float cort = step(0.55, azar(floor(mundo.xz * 0.7))) * smoothstep(0.35, 0.6, ruido(vec2(UV.x * 9.0, 1.0))); c = mix(c * 0.5, vec3(0.30, 0.28, 0.25), cort * 0.5); SPECULAR = 0.8; }
	else if (mat == 5) { METALLIC = 0.4; }
	else if (mat == 11) { c *= 0.35; }
	if (mojado > 0.0) { c *= mix(1.0, 0.72, mojado * (mat == 6 ? 0.0 : 1.0)); r = mix(r, r * 0.6, mojado); }
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(n + t * d.x + b * d.y), 0.0)).xyz);
	ALBEDO = c; ROUGHNESS = r;
}
