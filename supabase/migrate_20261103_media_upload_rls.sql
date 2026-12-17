-- 修复 media 桶上传被 RLS 拒绝（头像 / 帖子配图 / 视频 全挂）
-- ---------------------------------------------------------------------
-- 现象：用户上传头像报「头像上传失败」，帖子配图、视频同样上传不了。
--
-- 根因：客户端（web/src/utils/media.js、ProfileEditView.vue）的路径约定是
--   avatars/<uid>/<file>、posts/<uid>/<file>、videos/<uid>/<file>
-- 而 media_auth_insert 策略照抄了 verify-docs 的约定，只认
--   (storage.foldername(name))[1] = auth.uid()
-- ——第一段是「类别」不是 uid，于是每一笔上传都被 RLS 判定越权，HTTP 403。
-- 库里 media 桶至今只有一个对象（且 owner 为空，即服务端写入），佐证了这一点。
--
-- 顺带修掉第二、第三处：
--   ② 旧策略校验 metadata->>'content-type'，而 Supabase 现在写的是
--      metadata->>'mimetype'（见 storage.objects 里那条对象的 metadata）：
--      该表达式恒为 NULL → 任何类型都被拒，等于把整个桶封死。
--      这也是 media 桶至今只有 1 个对象、且 owner 为空（服务端写入）的原因。
--   ③ content-type 白名单里没有视频类型，视频即使路径对了也会被拒。
--
-- 修复方式：接受两种路径布局（<uid>/... 与 <类别>/<uid>/...），
-- 类别限制在已知前缀内，避免有人拿别人的 uid 当第二段拼路径绕过；
-- 类型同时兼容 mimetype（现在）与 content-type（历史写法）。
-- ---------------------------------------------------------------------

drop policy if exists media_auth_insert on storage.objects;
create policy media_auth_insert on storage.objects
  for insert to public
  with check (
    bucket_id = 'media'
    and auth.role() = 'authenticated'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (
        (storage.foldername(name))[1] in ('avatars', 'posts', 'videos', 'intake', 'docs', 'covers')
        and (storage.foldername(name))[2] = auth.uid()::text
      )
    )
    and coalesce(metadata ->> 'mimetype', metadata ->> 'content-type', '') = any (array[
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf'
    ])
  );

-- 覆盖写 / 删自己的文件：同样的路径规则，否则 upsert 或删除会失败
drop policy if exists media_owner_update on storage.objects;
create policy media_owner_update on storage.objects
  for update to public
  using (
    bucket_id = 'media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (
        (storage.foldername(name))[1] in ('avatars', 'posts', 'videos', 'intake', 'docs', 'covers')
        and (storage.foldername(name))[2] = auth.uid()::text
      )
    )
  )
  with check (bucket_id = 'media');

drop policy if exists media_owner_delete on storage.objects;
create policy media_owner_delete on storage.objects
  for delete to public
  using (
    bucket_id = 'media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (
        (storage.foldername(name))[1] in ('avatars', 'posts', 'videos', 'intake', 'docs', 'covers')
        and (storage.foldername(name))[2] = auth.uid()::text
      )
    )
  );
