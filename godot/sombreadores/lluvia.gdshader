shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, world_vertex_coords, blend_mix, shadows_disabled, fog_disabled;
// Lluvia: una sola malla de rayas que da la vuelta alrededor de la cámara (no hace falta emitir nada). Cada raya se estira según lo que
// se mueve respecto a la cámara, así que a 100 km/h viene de frente. Las de UV.y ≥ 2 son salpicaduras en el suelo.
uniform highp sampler2D alturas : filter_nearest, repeat_disable;
uniform float lado = 1536.0;
uniform float celdas = 1024.0;
uniform vec3 camara; uniform vec3 vel; // de la cámara
uniform float t = 0.0; // propio, acotado: TIME crece demasiado para la precisión del móvil
uniform vec4 tono : source_color = vec4(0.78, 0.83, 0.9, 0.4);
const vec3 CAJA = vec3(22.0, 12.0, 22.0);
const vec3 CAE = vec3(1.6, -13.0, 0.9);
varying float a;
float alt(vec2 p) {
	vec2 q = clamp(p, vec2(0.0), vec2(celdas)); ivec2 i = ivec2(min(floor(q), vec2(celdas - 1.0))); vec2 f = q - vec2(i);
	return mix(mix(texelFetch(alturas, i, 0).r, texelFetch(alturas, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(alturas, i + ivec2(0, 1), 0).r, texelFetch(alturas, i + ivec2(1, 1), 0).r, f.x), f.y);
}
void vertex() {
	vec3 az = CUSTOM0.xyz; float lado_ = UV.x, punta = fract(UV.y) * 2.0;
	if (UV.y < 1.5) {
		vec3 p = mod(az * CAJA + CAE * t * mix(0.85, 1.15, CUSTOM0.w) - camara, CAJA) - CAJA * 0.5; vec3 raya = (CAE - vel) * 0.022; // (22 ms de obturador)
		float l = length(raya); raya *= clamp(l, 0.22, 0.55) / l; vec3 q = p + raya * (punta - 0.5); vec3 x = normalize(cross(raya, p + vec3(0.001)));
		float d = length(p); VERTEX = camara + q + x * lado_ * 0.0035 * (1.0 + d * 0.16); a = smoothstep(1.2, 3.0, d) * (1.0 - smoothstep(7.0, 11.0, d));
	} else {
		float v = fract(t * 2.6 + CUSTOM0.w), vez = floor(t * 2.6 + CUSTOM0.w); vec2 o = fract(az.xz + vec2(vez * 0.371, vez * 0.713)) * CAJA.xz; o = mod(o - camara.xz, CAJA.xz) - CAJA.xz * 0.5 + camara.xz;
		vec3 c = vec3(o.x, alt((o / lado + 0.5) * celdas), o.y), m = normalize(camara - c), x = normalize(cross(vec3(0.0, 1.0, 0.0), m)); float s = 0.03 + 0.07 * v;
		VERTEX = c + x * lado_ * s + vec3(0.0, punta * s * 1.1, 0.0); a = (1.0 - v) * 0.8 * (1.0 - smoothstep(6.0, 11.0, distance(camara, c)));
	}
}
void fragment() { ALBEDO = tono.rgb; ALPHA = a * tono.a * (UV.y < 1.5 ? 1.0 - abs(UV.x) * 0.5 : smoothstep(1.0, 0.2, abs(UV.x)) * (1.0 - fract(UV.y) * 1.6)); }
