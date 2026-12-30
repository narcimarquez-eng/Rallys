shader_type spatial;
// Igual que follaje.gdshader, pero sin recibir sombras: las copas densas se taparían a sí mismas y saldrían negras
render_mode cull_disabled, diffuse_burley, shadows_disabled;
uniform sampler2D color_tex : source_color, filter_linear_mipmap_anisotropic;
uniform vec4 tinte : source_color = vec4(1.0);
uniform float viento = 0.05;
uniform float corte = 0.4;
uniform float hacia_arriba = 0.5; // normales hacia el cielo: el follaje se ilumina como una masa
uniform float hasta = 0.0;        // m a los que se desvanece (0: nunca)
varying float var_color;
varying vec3 n_copa; // normal de la hoja sin darle la vuelta por la cara de atrás
void vertex() {
	vec3 o = MODEL_MATRIX[3].xyz;
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float alto = max(0.0, w.y - o.y);
	float f = TIME * 1.7 + o.x * 0.37 + o.z * 0.23;
	vec3 mueve = vec3(sin(f + w.y * 0.4), 0.0, cos(f * 0.83 + w.x)) * viento * alto;
	if (hasta > 0.0) { float d = distance(CAMERA_POSITION_WORLD, o); VERTEX *= 1.0 - smoothstep(hasta * 0.7, hasta, d); }
	VERTEX += (inverse(MODEL_MATRIX) * vec4(mueve, 0.0)).xyz;
	// la copa se ilumina como un volumen: de su eje hacia fuera y hacia arriba
	vec3 fuera = w - o; fuera.y = max(0.0, fuera.y) * 0.25;
	vec3 nw = normalize(mix(normalize(fuera + vec3(0.0, 0.05, 0.0)), vec3(0.0, 1.0, 0.0), hacia_arriba));
	n_copa = (VIEW_MATRIX * vec4(nw, 0.0)).xyz;
	var_color = fract(sin(dot(o.xz, vec2(12.9898, 78.233))) * 43758.5453);
}
void fragment() {
	vec4 c = texture(color_tex, UV);
	ALBEDO = c.rgb * tinte.rgb * mix(0.75, 1.15, var_color);
	if (c.a * 1.25 < corte) discard; // (con ALPHA_SCISSOR + depth_prepass_alpha se perdía la luz directa)
	NORMAL = normalize(n_copa);
	ROUGHNESS = 0.85; SPECULAR = 0.15;
	EMISSION = ALBEDO * 0.12; // algo de luz que traspasa las hojas
}
