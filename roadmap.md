# Correções de segurança
- [ ] Retirar credencial versionada e corrigir regra de exclusão: bloqueado pela proteção da plataforma; exige rotação e intervenção do proprietário.
- [x] Proteger painel e endpoints administrativos com Supabase Auth e papel admin; testes locais concluídos.
- [x] Verificar assinatura do webhook e confirmação real no retorno do checkout; testes simulados concluídos.
- [x] Executar testes sem pagamentos reais e documentar limites do deploy.
- [ ] Validar login administrativo e pagamentos ponta a ponta no ambiente real: aguarda conta com papel admin, configuração de assinatura e atualização no Render.