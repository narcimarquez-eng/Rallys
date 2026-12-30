shader_type spatial;
render_mode cull_disabled, world_vertex_coords, diffuse_burley;
// Personas y animales sin esqueleto: las matrices de los huesos de cada cuadro están horneadas en la textura «huesos» (tres texels
// por hueso, una fila por cuadro). CUSTOM0: hueso 1, hueso 2, peso del 1.º, color empaquetado (los animales no llevan foto).
uniform highp sampler2D huesos : filter_nearest, repeat_disable;
uniform sampler2D foto : source_color, filter_linear_mipmap;
uniform highp sampler2D alturas : filter_nearest, repeat_disable;
uniform float lado = 1536.0;
uniform float celdas = 1024.0;
uniform bool persona = true;
uniform float luz = 1.0;
uniform float fps = 12.0;
uniform vec2 quieto; // primera fila y número de cuadros
uniform vec2 alegre[3];
uniform vec3 coche = vec3(0.0, -999.0, 0.0);
uniform vec2 coche_z = vec2(0.0, 1.0);
uniform bool pueblo = false; // COLOR de cada persona: hacia dónde tiene la pared (x, z), cuánto puede echarse atrás y cuánto a los lados
varying vec3 color;
// personas  · INSTANCE_CUSTOM: azar, qué hace al animar (0…2), ganas (0: no anima), azar 2
// animales  · INSTANCE_CUSTOM: fila en el movimiento A, fila en el B, mezcla, tono

float alt(vec2 p) {
	vec2 q = clamp(p, vec2(0.0), vec2(celdas));
	ivec2 i = ivec2(min(floor(q), vec2(celdas - 1.0))); vec2 f = q - vec2(i);
	float a = texelFetch(alturas, i, 0).r, b = texelFetch(alturas, i + ivec2(1, 0), 0).r;
	float c = texelFetch(alturas, i + ivec2(0, 1), 0).r, d = texelFetch(alturas, i + ivec2(1, 1), 0).r;
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void suma(int h, int fila, float w, inout vec4 a, inout vec4 b, inout vec4 c) {
	if (w < 0.002) return;
	a += texelFetch(huesos, ivec2(h * 3, fila), 0) * w; b += texelFetch(huesos, ivec2(h * 3 + 1, fila), 0) * w; c += texelFetch(huesos, ivec2(h * 3 + 2, fila), 0) * w;
}
void pose(vec4 dv, float fila, float w, inout vec4 a, inout vec4 b, inout vec4 c) {
	int f = int(floor(fila)); float k = fila - float(f); int h1 = int(dv.x + 0.5), h2 = int(dv.y + 0.5); float p = dv.z;
	suma(h1, f, w * (1.0 - k) * p, a, b, c); suma(h1, f + 1, w * k * p, a, b, c);
	suma(h2, f, w * (1.0 - k) * (1.0 - p), a, b, c); suma(h2, f + 1, w * k * (1.0 - p), a, b, c);
}
float bucle(vec2 clip, float t) { return clip.x + fract(t * fps / clip.y) * clip.y; }
void vertex() {
	vec4 q = INSTANCE_CUSTOM; vec3 o = MODEL_MATRIX[3].xyz; float esc = length(MODEL_MATRIX[1].xyz);
	vec3 p = (inverse(MODEL_MATRIX) * vec4(VERTEX, 1.0)).xyz, n = normalize(transpose(mat3(MODEL_MATRIX)) * NORMAL);
	vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
	if (persona) {
		vec2 r = o.xz - coche.xz; float d = length(r) + abs(o.y - coche.y) * 0.5;
		float anima = smoothstep(75.0, 35.0, d + (q.x - 0.5) * 40.0) * q.z, t = TIME * mix(0.9, 1.12, q.w) + q.x * 37.0;
		pose(CUSTOM0, bucle(quieto, t), 1.0 - anima, a, b, c);
		if (anima > 0.0) pose(CUSTOM0, bucle(alegre[int(q.y + 0.5)], t), anima, a, b, c);
		p = vec3(dot(a, vec4(p, 1.0)), dot(b, vec4(p, 1.0)), dot(c, vec4(p, 1.0))); n = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n));
		// sigue al coche con el cuerpo, sin darle nunca la espalda a la carretera
		vec3 z = normalize(MODEL_MATRIX[2].xyz); float yo = atan(z.x, z.z), hacia = atan(-r.x, -r.y) - yo; hacia = atan(sin(hacia), cos(hacia));
		yo += clamp(hacia, -1.25, 1.25) * smoothstep(3.0, 1.9, abs(hacia)) * smoothstep(80.0, 45.0, d);
		float s = sin(yo), k = cos(yo); p = vec3(k * p.x + s * p.z, p.y, -s * p.x + k * p.z); n = vec3(k * n.x + s * n.z, n.y, -s * n.x + k * n.z);
		// y se aparta: por dentro de siete metros se echa atrás, y a menos de tres no llega nadie
		float dd = max(length(r), 0.01); if (abs(o.y - coche.y) < 5.0 && dd < 7.0) {
			vec2 va = r / dd * (mix(3.4, 7.0, dd / 7.0) - dd);
			if (pueblo) { // …hasta donde le deje la pared: se pega a ella en vez de atravesarla
				vec2 f = COLOR.xy, u = vec2(f.y, -f.x), antes = o.xz; o.xz += f * clamp(dot(va, f), 0.0, COLOR.z) + u * clamp(dot(va, u), -COLOR.w, COLOR.w);
				o.y += alt((o.xz / lado + 0.5) * celdas) - alt((antes / lado + 0.5) * celdas);
				vec2 e = o.xz - coche.xz; e = abs(vec2(dot(e, coche_z), dot(e, vec2(coche_z.y, -coche_z.x)))); esc *= smoothstep(0.0, 0.35, max(e.x - 2.4, e.y - 1.0)); // si el coche sube a la acera, que no lo pise
			} else o.xz += va;
		}
		if (!pueblo) o.y = alt((o.xz / lado + 0.5) * celdas);
		VERTEX = o + p * esc; NORMAL = normalize(n); color = vec3(1.0);
	} else {
		pose(CUSTOM0, q.x, 1.0 - q.z, a, b, c); if (q.z > 0.0) pose(CUSTOM0, q.y, q.z, a, b, c);
		p = vec3(dot(a, vec4(p, 1.0)), dot(b, vec4(p, 1.0)), dot(c, vec4(p, 1.0))); n = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n));
		VERTEX = (MODEL_MATRIX * vec4(p, 1.0)).xyz; NORMAL = normalize(mat3(MODEL_MATRIX) * n);
		highp float e = CUSTOM0.w; vec3 v = vec3(floor(e / 65536.0), floor(mod(e, 65536.0) / 256.0), mod(e, 256.0)) / 255.0; color = pow(v, vec3(2.2)) * q.w;
	}
}
void fragment() {
	vec4 c = persona ? texture(foto, UV) : vec4(1.0);
	if (c.a < 0.45) discard;
	ALBEDO = c.rgb * color * luz; ROUGHNESS = 0.85; SPECULAR = 0.2;
	if (!FRONT_FACING) NORMAL = -NORMAL;
}
