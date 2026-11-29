-- Foto do produto exibida no cardápio e no painel.
-- Aceita um caminho servido pelo próprio site (/produtos/...) ou um endereço https.
ALTER TABLE produtos ADD COLUMN IF NOT EXISTS imagem_url VARCHAR(500);
