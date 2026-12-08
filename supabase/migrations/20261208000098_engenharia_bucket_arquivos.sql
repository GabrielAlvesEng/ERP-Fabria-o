-- Decisão 149/151: o bucket 'engenharia' aceitava só imagens (lista de materiais).
-- As peças de produção guardam DXF, IGES e PDF na pasta producao/. Tamanho máximo sobe para 50 MB (IGES pode ser grande).
update storage.buckets
set allowed_mime_types = array[
      'image/png', 'image/jpeg', 'image/webp', 'image/gif',
      'application/pdf', 'application/dxf', 'image/vnd.dxf', 'image/x-dxf', 'model/iges', 'application/iges',
      'application/octet-stream'],
    file_size_limit = 52428800
where id = 'engenharia';
