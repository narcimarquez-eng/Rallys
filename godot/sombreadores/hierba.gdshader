shader_type spatial;
render_mode cull_disabled, world_vertex_coords, diffuse_burley;
// Hierba de briznas sueltas: cada una es una tira curva que nace del terreno. La malla solo trae los datos de la brizna
// (CUSTOM0: raíz x, raíz z, altura 0…1, azar · CUSTOM1: largo, ancho, caída x, caída z · UV: lado, azar2 (+1: espiga));
// aquí se le da forma, se mece con el viento, se aplasta bajo el coche y se quita de la carretera y de la roca.
uniform highp sampler2D alturas : filter_nearest, repeat_disable;
uniform sampler2D normales : filter_linear, repeat_disable, hint_default_white;
uniform sampler2D mapa : filter_linear, repeat_disable;
uniform float lado = 1536.0;
uniform float celdas = 1024.0;
uniform float alcance = 40.0;
uniform bool mata = false;   // matas altas ya colocadas: no miran el mapa
uniform float luz = 1.0;
uniform float cuanta = 1.0; // en el desierto, poca y seca
uniform vec4 coche = vec4(0.0, -999.0, 0.0, 2.2); // x y z, media longitud
uniform vec2 coche_z = vec2(0.0, 1.0);
varying vec3 color;
varying vec3 n_brizna;
varying float alto_;

float alt(vec2 p) {
	vec2 q = clamp(p, vec2(0.0), vec2(celdas));
	ivec2 i = ivec2(min(floor(q), vec2(celdas - 1.0))); vec2 f = q - vec2(i);
	float a = texelFetch(alturas, i, 0).r, b = texelFetch(alturas, i + ivec2(1, 0), 0).r;
	float c = texelFetch(alturas, i + ivec2(0, 1), 0).r, d = texelFetch(alturas, i + ivec2(1, 1), 0).r;
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float azar(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(azar(i), azar(i + vec2(1, 0)), f.x), mix(azar(i + vec2(0, 1)), azar(i + vec2(1, 1)), f.x), f.y);
}
void vertex() {
	vec3 raiz = (MODEL_MATRIX * vec4(CUSTOM0.x, 0.0, CUSTOM0.y, 1.0)).xyz;
	float t = CUSTOM0.z, az = CUSTOM0.w, az2 = fract(UV.y), espiga = step(1.0, UV.y);
	vec2 cae = (MODEL_MATRIX * vec4(CUSTOM1.z, 0.0, CUSTOM1.w, 0.0)).xz;
	float h = CUSTOM1.x * length(MODEL_MATRIX[1].xyz), ancho = CUSTOM1.y;
	raiz.y = alt((raiz.xz / lado + 0.5) * celdas);
	float d = distance(CAMERA_POSITION_WORLD, raiz);
	vec2 uv = (raiz.xz / lado * celdas + celdas * 0.5 + 0.5) / (celdas + 1.0);
	vec4 nm = textureLod(normales, uv, 0.0), m = textureLod(mapa, uv, 0.0);
	vec3 nt = vec3(nm.r * 2.0 - 1.0, 0.0, nm.g * 2.0 - 1.0); nt.y = sqrt(max(0.05, 1.0 - dot(nt, nt)));
	float macro = ruido(raiz.xz * 0.021), medio = ruido(raiz.xz * 0.16), chico = ruido(raiz.xz * 0.7);
	float ve = 1.0 - smoothstep(0.86, 1.0, d / (alcance * mix(0.4, 1.0, az)));
	if (!mata) {
		float borde = abs(m.r * 255.0 - 127.5) / 10.0 - m.g * 12.75 + (chico - 0.5) * 1.6;
		float hay = smoothstep(0.1, 2.6, borde) * (1.0 - m.a * 0.35) * mix(0.62, 1.2, smoothstep(0.2, 0.7, chico * 0.55 + medio * 0.45));
		hay *= cuanta < 0.5 ? cuanta * 4.0 * smoothstep(0.5, 0.8, medio) : 1.0;
		hay *= 1.0 - smoothstep(0.5, 0.85, nm.a * 2.0 + (medio - 0.5) * 0.3);
		ve *= smoothstep(0.0, 0.12, hay - az2);
		h *= mix(0.4, 1.0, smoothstep(0.3, 4.5, borde)) * mix(0.55, 1.35, medio) * mix(0.75, 1.2, chico);
	}
	// viento: rachas que recorren la ladera y un temblor propio
	float racha = 0.5 + 0.5 * sin(dot(raiz.xz, vec2(0.21, 0.13)) - TIME * 1.5 + medio * 4.0);
	cae += vec2(0.8, 0.55) * (0.08 + 0.26 * racha) + vec2(sin(TIME * 3.7 + az * 40.0), cos(TIME * 3.1 + az2 * 40.0)) * 0.05;
	// el coche la tumba a su paso
	vec2 r = raiz.xz - coche.xz; float cz = dot(r, coche_z), cx = r.x * coche_z.y - r.y * coche_z.x;
	float pisa = (1.0 - smoothstep(0.75, 1.25, abs(cx))) * (1.0 - smoothstep(coche.w * 0.85, coche.w + 0.5, abs(cz))) * (1.0 - smoothstep(1.0, 2.0, abs(raiz.y - coche.y)));
	h *= mix(1.0, 0.2, pisa); cae += normalize(r + vec2(0.001)) * pisa;
	float lc = length(cae); if (lc > 1.15) { cae *= 1.15 / lc; lc = 1.15; }
	h *= ve;
	vec3 c = raiz + vec3(cae.x * t * t, t * (1.0 - 0.36 * lc * lc * t), cae.y * t * t) * h;
	c.y -= 0.015;
	// ancho: se ve siempre algo de frente y de lejos engorda para no parpadear
	vec3 v = normalize(CAMERA_POSITION_WORLD - raiz); vec2 der = normalize(vec2(v.z, -v.x) + vec2(0.0001));
	vec2 per = normalize(vec2(-cae.y, cae.x) + vec2(0.0001)); per *= dot(per, der) < 0.0 ? -1.0 : 1.0; per = normalize(mix(per, der, 0.55));
	float perfil = mix(1.0 - t * t * 0.96, t < 0.66 ? 0.32 : (t < 0.97 ? 1.25 : 0.1), espiga);
	float w = ancho * perfil * (1.0 + d * 0.055) * ve;
	VERTEX = c + vec3(per.x, 0.0, per.y) * UV.x * w;
	NORMAL = normalize(nt * 1.4 + vec3(per.x, 0.0, per.y) * UV.x * 0.45 + v * vec3(0.25, 0.0, 0.25));
	n_brizna = (VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz;
	// color: verde u oro según las mismas manchas que pinta el terreno, más oscuro junto al suelo
	float seca = smoothstep(0.35, 0.75, macro * 0.7 + medio * 0.3);
	float oro = clamp(seca * 0.6 + (az - 0.5) * 0.9 + (mata ? 0.02 : -0.08) + (cuanta < 0.5 ? 0.55 : 0.0), 0.0, 1.0);
	vec3 verde = mix(vec3(0.105, 0.150, 0.034), vec3(0.215, 0.255, 0.070), az2), paja = mix(vec3(0.27, 0.215, 0.085), vec3(0.40, 0.33, 0.15), az2);
	color = mix(verde, paja, oro); color = mix(color, vec3(0.40, 0.31, 0.15), espiga * smoothstep(0.3, 0.7, t));
	color = mix(color, paja, smoothstep(0.75, 1.0, t) * 0.35); // puntas tostadas
	color *= mix(mix(0.38, 0.75, smoothstep(10.0, 45.0, d)), 1.1, smoothstep(0.0, 0.7, t)) * mix(0.85, 1.12, chico) * luz;
	alto_ = t;
}
void fragment() {
	ALBEDO = color;
	NORMAL = normalize(n_brizna); // la misma por las dos caras
	ROUGHNESS = 0.9; SPECULAR = 0.08;
	BACKLIGHT = color * 0.3 * alto_;
}
