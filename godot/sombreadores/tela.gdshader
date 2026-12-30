shader_type spatial;
render_mode cull_back, diffuse_burley;
// Tela de las banderolas: ondea desde el mástil (x = 0) hacia el borde suelto
uniform sampler2D color_tex : source_color, filter_linear_mipmap_anisotropic;
uniform float tela = 1.0;
void vertex() {
	vec3 o = MODEL_MATRIX[3].xyz; float x = max(0.0, VERTEX.x) * tela, y = VERTEX.y, f = TIME * 4.6 + o.x * 1.7 + o.z;
	float racha = 0.65 + 0.35 * sin(TIME * 0.9 + o.x * 0.3), k = x * x / (x + 0.12) * racha;
	float a = f - x * 7.0 + y * 1.6, b = f * 0.63 + y * 3.1 - x * 3.0;
	VERTEX.z += (sin(a) * 0.17 + sin(b) * 0.10 + 0.22) * k;
	VERTEX.x -= k * 0.05 * (1.0 + sin(a));
	float px = (-7.0 * cos(a) * 0.17 - 3.0 * cos(b) * 0.10 + 0.2) * min(1.0, x * 3.0) * racha, py = (1.6 * cos(a) * 0.17 + 3.1 * cos(b) * 0.10) * k;
	NORMAL = normalize(vec3(-px, -py, 1.0)) * sign(NORMAL.z);
}
void fragment() {
	vec3 c = texture(color_tex, UV).rgb;
	ALBEDO = c * COLOR.rgb; ROUGHNESS = 0.8; SPECULAR = 0.2; BACKLIGHT = c * 0.35;
}
