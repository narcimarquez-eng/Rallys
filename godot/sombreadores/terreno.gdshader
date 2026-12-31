shader_type spatial;
render_mode cull_back, diffuse_burley;
// Terreno: una malla plana repetida por trozos que el vértice levanta con el mapa de alturas; la carretera se dibuja
// con la distancia a su eje (mapa.r), así que su borde sale nítido aunque el mapa sea de 1,5 m por texel.
uniform highp sampler2D alturas : filter_nearest, repeat_disable;
uniform sampler2D normales : filter_linear, repeat_disable, hint_default_white;
uniform sampler2D mapa : filter_linear, repeat_disable;
uniform sampler2DArray suelo_color : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray suelo_normal : filter_linear_mipmap_anisotropic, repeat_enable;
uniform float lado = 1536.0;
uniform float celdas = 1024.0;
uniform bool lejano = false;
uniform bool detalle = true;
uniform bool desierto = false; // mesetas: estratos en las paredes y arena en lo llano
uniform float rebote = 0.05; // en el desierto, la luz que devuelve el suelo a las paredes en sombra: sin ella parecen agujeros
uniform bool pueblo = false; // cemento entre las casas; las calles son malla aparte
uniform float mojado = 0.0;
varying vec3 mundo;
varying float dist_cam;

float alt(vec2 p) { // p en celdas
	vec2 q = clamp(p, vec2(0.0), vec2(celdas));
	ivec2 i = ivec2(min(floor(q), vec2(celdas - 1.0))); vec2 f = q - vec2(i);
	float a = texelFetch(alturas, i, 0).r, b = texelFetch(alturas, i + ivec2(1, 0), 0).r;
	float c = texelFetch(alturas, i + ivec2(0, 1), 0).r, d = texelFetch(alturas, i + ivec2(1, 1), 0).r;
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void vertex() {
	vec3 w = (MODEL_MATRIX * vec4(VERTEX.x, 0.0, VERTEX.z, 1.0)).xyz;
	float y = alt((w.xz / lado + 0.5) * celdas);
	VERTEX.y = y + VERTEX.y; // (y < 0 en los faldones que tapan las juntas entre niveles de detalle)
	mundo = vec3(w.x, y, w.z);
	NORMAL = vec3(0.0, 1.0, 0.0);
	dist_cam = distance(CAMERA_POSITION_WORLD, mundo);
}
float azar(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(azar(i), azar(i + vec2(1, 0)), f.x), mix(azar(i + vec2(0, 1)), azar(i + vec2(1, 1)), f.x), f.y);
}
void fragment() {
	vec2 uv = (mundo.xz / lado * celdas + celdas * 0.5 + 0.5) / (celdas + 1.0);
	vec4 nm = texture(normales, uv);
	vec3 n = vec3(nm.r * 2.0 - 1.0, 0.0, nm.g * 2.0 - 1.0); n.y = sqrt(max(0.05, 1.0 - dot(n, n))); n = normalize(n);
	float pend = nm.a * 2.0, macro = ruido(mundo.xz * 0.021), medio = ruido(mundo.xz * 0.16);
	vec4 m = lejano ? vec4(1.0, 0.18, 0.0, smoothstep(0.35, 0.6, ruido(mundo.xz * 0.006))) : texture(mapa, uv);
	// pesos: 0 hierba, 1 hierba seca, 2 roca, 3 tierra, 4 grava, 5 cuneta y suelo de bosque
	float roca = smoothstep(0.62, 0.95, pend + (medio - 0.5) * 0.35);
	if (desierto) { // de lejos la malla no resuelve los escalones: manda la pendiente del triángulo que se dibuja
		float fl = lejano ? 1.0 : smoothstep(160.0, 420.0, dist_cam) * 0.85;
		vec3 gn = cross(dFdx(mundo), dFdy(mundo)); gn *= sign(gn.y + 1e-9) / max(length(gn), 1e-6);
		pend = mix(pend, max(pend, length(gn.xz) / max(gn.y, 0.05)), fl); n = normalize(mix(n, gn, fl * 0.8));
		roca = smoothstep(mix(0.45, 0.10, fl), mix(0.75, 0.34, fl), pend + (medio - 0.5) * mix(0.35, 0.08, fl));
	}
	float seca = smoothstep(0.35, 0.75, macro * 0.7 + medio * 0.3);
	float w0 = (1.0 - seca) * 0.75, w1 = seca * 0.8 + 0.25, w5 = m.a * 0.75, w3 = 0.0, w4 = 0.0;
	w0 *= 1.0 - w5; w1 *= 1.0 - w5;
	if (desierto) { // arena a rodales; entre medias, grava, pedregal y barro seco
		float a = ruido(mundo.xz * 0.034 + 3.0) * 0.6 + ruido(mundo.xz * 0.11 + 9.0) * 0.4, b = ruido(mundo.xz * 0.052 + 21.0) * 0.65 + medio * 0.35, bajo = smoothstep(0.97, 0.80, nm.b);
		w0 = smoothstep(0.60, 0.76, a) * 0.85; w1 = (1.0 - w0) * smoothstep(0.56, 0.36, b); w4 = (1.0 - w0) * smoothstep(0.32, 0.50, b); w5 = max(bajo, smoothstep(0.18, 0.45, pend)) * 0.9; w0 *= 1.0 - w5;
	}
	float lat = abs(m.r * 255.0 - 127.5) / 10.0, semi = m.g * 12.75, borde = lat - semi;
	float pista = 0.0, rodera = 0.0;
	if (!lejano) {
		float irreg = (ruido(mundo.xz * 0.9) - 0.5) * 1.3 + (ruido(mundo.xz * 3.1) - 0.5) * 0.5;
		pista = 1.0 - smoothstep(-0.35, 0.35, borde + irreg);
		float orilla = 1.0 - smoothstep(0.6, 2.6, borde + irreg);
		w5 = mix(w5, 1.0, orilla * 0.85); w0 *= 1.0 - orilla * 0.85; w1 *= 1.0 - orilla * 0.85;
		roca *= 1.0 - max(pista, orilla * 0.5);
		float g = smoothstep(0.35, 0.65, m.b);
		w3 = pista * (1.0 - g); w4 = mix(w4 * (1.0 - orilla * 0.85), g, pista); w0 *= 1.0 - pista; w1 *= 1.0 - pista; w5 *= 1.0 - pista;
		vec2 rd = vec2((lat - 0.85 + (medio - 0.5) * 0.5) / 0.38, (lat - 2.1) / 0.4); rd = exp(-rd * rd); rodera = (rd.x + 0.35 * rd.y) * pista;
	}
	w0 *= 1.0 - roca; w1 *= 1.0 - roca; w5 *= 1.0 - roca; if (desierto) w4 *= 1.0 - roca;
	if (pueblo) { float u = lejano ? 0.0 : smoothstep(0.3, 0.6, m.a + (medio - 0.5) * 0.3); w0 = 1.0 - u; w1 = u; w5 = 0.0; w3 = 0.0; w4 = 0.0; roca = 0.0; pista = 0.0; rodera = 0.0; }
	float peso[6] = {w0, w1, roca, w3, w4, w5};
	const float esc[6] = {0.22, 0.25, 0.10, 0.30, 0.34, 0.28};
	vec3 color = vec3(0.0); vec4 nr = vec4(0.0); float tot = 0.0;
	float k = lejano ? 0.12 : 1.0;
	for (int i = 0; i < 6; i++) {
		if (peso[i] < 0.02) continue;
		vec2 p = mundo.xz;
		if (i == 2) p = abs(n.x) > abs(n.z) ? mundo.zy : mundo.xy; // la roca, proyectada de lado
		p *= esc[i] * k;
		vec4 c = texture(suelo_color, vec3(p, float(i)));
		vec4 q = texture(suelo_normal, vec3(p, float(i)));
		if (detalle || desierto) { // segunda escala, para que no se vea la repetición
			float f = smoothstep(desierto ? 5.0 : 12.0, desierto ? 40.0 : 60.0, dist_cam) * (desierto && i != 2 ? 0.8 : 0.65);
			vec2 p2 = desierto ? mat2(vec2(0.80, 0.60), vec2(-0.60, 0.80)) * p * 0.217 : p.yx * 0.173; // (girada, que las hileras de piedras no se alineen)
			c = mix(c, texture(suelo_color, vec3(p2, float(i))), f);
		}
		if (desierto && i == 2) { // las dos caras fundidas, sin costura en las esquinas de la pared
			vec2 o = (abs(n.x) > abs(n.z) ? mundo.xy : mundo.zy) * esc[i] * k; float u = min(abs(n.x), abs(n.z)) / max(abs(n.x) + abs(n.z), 1e-4); u = smoothstep(0.22, 0.5, u) * 0.5;
			c = mix(c, texture(suelo_color, vec3(o, 2.0)), u); q = mix(q, texture(suelo_normal, vec3(o, 2.0)), u);
		}
		float w = peso[i] * (0.15 + c.a); w *= w;
		color += c.rgb * w; nr += q * w; tot += w;
	}
	color /= tot; nr /= tot;
	color *= mix(0.78, 1.18, ruido(mundo.xz * 0.045 + 7.0)) * mix(0.9, 1.1, medio);
	if (desierto) {
		float y = mundo.y + (medio - 0.5) * 2.5 + (macro - 0.5) * 9.0, capa = ruido(vec2(y * 0.32, 3.0)), fina = ruido(vec2(y * 1.7, 9.0));
		vec3 estrato = mix(vec3(0.95, 0.55, 0.40), vec3(1.55, 1.18, 0.92), smoothstep(0.25, 0.75, capa)) * mix(0.82, 1.14, fina);
		color = mix(color * vec3(1.45, 1.02, 0.82), color * estrato, roca);
	} else if (pueblo) color = mix(mix(color * 0.9, vec3(0.115, 0.125, 0.045) * (0.6 + dot(color, vec3(1.2))), smoothstep(0.4, 0.6, macro) * 0.75), vec3(dot(color, vec3(0.33))) * vec3(3.4, 3.2, 2.9), w1);
	else color = mix(color, color * vec3(1.12, 1.02, 0.80), (w0 + w1) * 0.7);
	color *= 1.0 - rodera * 0.24; // roderas: tierra apretada, más oscura y algo más lisa
	color = mix(color, color * 1.14, pista * (1.0 - rodera) * 0.6);
	vec2 nt = (nr.rg * 2.0 - 1.0) * (1.0 - smoothstep(40.0, 160.0, dist_cam)) * (1.0 - rodera * 0.4);
	vec3 nw = normalize(n + vec3(nt.x, 0.0, -nt.y) * 0.9);
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
	ALBEDO = color;
	ROUGHNESS = clamp(nr.b + 0.08, 0.5, 1.0);
	SPECULAR = 0.25;
	if (desierto) EMISSION = color * mix(vec3(1.0, 0.9, 0.82), vec3(0.8), mojado) * rebote * (0.25 + 0.75 * roca) * (1.0 - 0.5 * mojado);
	if (mojado > 0.0) { // más oscuro y con brillo; en las roderas y en los hoyos se queda el agua
		float hoyo = lejano ? 0.0 : smoothstep(0.60, 0.74, ruido(mundo.xz * vec2(0.33, 0.31) + 3.0) + rodera * 0.16 + (1.0 - nr.a) * 0.08) * pista * smoothstep(0.55, 0.9, mojado);
		ALBEDO = color * mix(1.0, mix(0.62, 0.45, pista), mojado) * (1.0 - hoyo * 0.45);
		ROUGHNESS = mix(ROUGHNESS, mix(0.72, 0.42, pista), mojado * (1.0 - roca * 0.3)); ROUGHNESS = mix(ROUGHNESS, 0.06, hoyo); SPECULAR = mix(0.25, 0.5, mojado);
		NORMAL = normalize((VIEW_MATRIX * vec4(normalize(mix(nw, n, hoyo * 0.96)), 0.0)).xyz);
	}
	AO = nm.b * mix(1.0, nr.a, 0.8); AO_LIGHT_AFFECT = 0.25;
}
